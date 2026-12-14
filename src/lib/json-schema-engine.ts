import type { JsonSchemaNode } from "./json-schema-catalog";

export interface JsonCompletionItem {
  label: string;
  kind: "property" | "enum" | "boolean" | "snippet" | "value";
  typeLabel: string;
  description: string;
  required?: boolean;
  insertText: string;
  cursorOffset: number;
  replaceStart: number;
  replaceEnd: number;
}

export interface JsonDiagnostic {
  line: number;
  col: number;
  severity: "error" | "warning";
  message: string;
}

/* ============================================================================
 * 1. JSON Schema Pointer ($ref) & Combinator (allOf / anyOf / oneOf) Resolver
 * ========================================================================== */
function resolveRef(
  root: JsonSchemaNode,
  ref: string
): JsonSchemaNode | null {
  if (!ref.startsWith("#/")) return null;
  const parts = ref
    .slice(2)
    .split("/")
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  let cur: unknown = root;
  for (const part of parts) {
    if (cur && typeof cur === "object" && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }
  return cur && typeof cur === "object" ? (cur as JsonSchemaNode) : null;
}

export function resolveSchemaNode(
  root: JsonSchemaNode,
  node: JsonSchemaNode | null | undefined,
  depth = 0
): JsonSchemaNode | null {
  if (!node || depth > 8) return node || null;
  let resolved: JsonSchemaNode = node;

  if (resolved.$ref) {
    const target = resolveRef(root, resolved.$ref);
    if (target) {
      const mergedTarget = resolveSchemaNode(root, target, depth + 1) || target;
      resolved = {
        ...mergedTarget,
        ...resolved,
        $ref: undefined,
      };
    }
  }

  if (Array.isArray(resolved.allOf) && resolved.allOf.length > 0) {
    const mergedProps: Record<string, JsonSchemaNode> = {
      ...(resolved.properties || {}),
    };
    const mergedReq = new Set<string>(resolved.required || []);
    let mergedDesc = resolved.description || resolved.markdownDescription;
    let mergedType = resolved.type;

    for (const sub of resolved.allOf) {
      const rSub = resolveSchemaNode(root, sub, depth + 1);
      if (!rSub) continue;
      if (rSub.properties) Object.assign(mergedProps, rSub.properties);
      if (Array.isArray(rSub.required)) {
        for (const req of rSub.required) mergedReq.add(req);
      }
      if (!mergedDesc) mergedDesc = rSub.description || rSub.markdownDescription;
      if (!mergedType && rSub.type) mergedType = rSub.type;
    }

    resolved = {
      ...resolved,
      type: mergedType,
      description: mergedDesc,
      properties: Object.keys(mergedProps).length > 0 ? mergedProps : resolved.properties,
      required: mergedReq.size > 0 ? Array.from(mergedReq) : resolved.required,
    };
  }

  return resolved;
}

function collectProperties(
  root: JsonSchemaNode,
  node: JsonSchemaNode,
  depth = 0
): {
  properties: Record<string, JsonSchemaNode>;
  required: Set<string>;
} {
  const properties: Record<string, JsonSchemaNode> = {};
  const required = new Set<string>();
  const r = resolveSchemaNode(root, node, depth);
  if (!r || depth > 6) return { properties, required };

  if (r.properties) {
    for (const [k, v] of Object.entries(r.properties)) {
      properties[k] = v;
    }
  }
  if (Array.isArray(r.required)) {
    for (const k of r.required) required.add(k);
  }

  for (const branch of [...(r.anyOf || []), ...(r.oneOf || [])]) {
    const sub = collectProperties(root, branch, depth + 1);
    for (const [k, v] of Object.entries(sub.properties)) {
      if (!properties[k]) properties[k] = v;
    }
  }

  return { properties, required };
}

function collectEnumsAndTypes(
  root: JsonSchemaNode,
  node: JsonSchemaNode,
  depth = 0
): {
  enums: unknown[];
  types: Set<string>;
  description: string;
} {
  const enums: unknown[] = [];
  const seen = new Set<string>();
  const types = new Set<string>();
  const r = resolveSchemaNode(root, node, depth);
  if (!r || depth > 6) return { enums, types, description: "" };

  const pushEnum = (v: unknown) => {
    const key = JSON.stringify(v);
    if (!seen.has(key)) {
      seen.add(key);
      enums.push(v);
    }
  };

  if (typeof r.type === "string") types.add(r.type);
  else if (Array.isArray(r.type)) {
    for (const t of r.type) types.add(t);
  }
  if (r.const !== undefined) pushEnum(r.const);
  if (Array.isArray(r.enum)) {
    for (const e of r.enum) pushEnum(e);
  }

  for (const branch of [...(r.anyOf || []), ...(r.oneOf || [])]) {
    const sub = collectEnumsAndTypes(root, branch, depth + 1);
    for (const t of sub.types) types.add(t);
    for (const e of sub.enums) pushEnum(e);
  }

  return {
    enums,
    types,
    description: r.description || r.markdownDescription || "",
  };
}

function walkSchemaPath(
  root: JsonSchemaNode,
  path: Array<string | number>
): JsonSchemaNode | null {
  let cur: JsonSchemaNode | null = resolveSchemaNode(root, root);
  for (const seg of path) {
    if (!cur) return null;
    cur = resolveSchemaNode(root, cur);
    if (!cur) return null;

    if (typeof seg === "number") {
      if (cur.items) {
        const itemSchema = Array.isArray(cur.items)
          ? cur.items[seg] || cur.items[0]
          : cur.items;
        cur = resolveSchemaNode(root, itemSchema);
      } else {
        // Check anyOf / oneOf array branches
        let foundArr: JsonSchemaNode | null = null;
        for (const b of [...(cur.anyOf || []), ...(cur.oneOf || [])]) {
          const rb = resolveSchemaNode(root, b);
          if (rb?.items) {
            foundArr = Array.isArray(rb.items) ? rb.items[0] : rb.items;
            break;
          }
        }
        cur = foundArr ? resolveSchemaNode(root, foundArr) : null;
      }
    } else {
      const { properties } = collectProperties(root, cur);
      if (properties[seg]) {
        cur = resolveSchemaNode(root, properties[seg]);
      } else if (
        cur.additionalProperties &&
        typeof cur.additionalProperties === "object"
      ) {
        cur = resolveSchemaNode(root, cur.additionalProperties);
      } else if (cur.patternProperties) {
        let matched: JsonSchemaNode | null = null;
        for (const [pat, pSchema] of Object.entries(cur.patternProperties)) {
          try {
            if (new RegExp(pat).test(seg)) {
              matched = pSchema;
              break;
            }
          } catch {
            /* ignore invalid regex */
          }
        }
        cur = matched ? resolveSchemaNode(root, matched) : null;
      } else {
        cur = null;
      }
    }
  }
  return cur ? resolveSchemaNode(root, cur) : null;
}

/* ============================================================================
 * 2. Cursor-Aware JSON Context Analyzer
 * ========================================================================== */
interface ContainerFrame {
  kind: "object" | "array";
  keys: Set<string>;
  expecting: "key" | "colon" | "value";
  currentKey: string | null;
  arrayIndex: number;
}

interface CursorAnalysis {
  path: Array<string | number>;
  context: "key" | "value" | "none";
  existingKeys: Set<string>;
  inString: boolean;
  prefix: string;
  replaceStart: number;
  replaceEnd: number;
  needsLeadingComma: boolean;
  needsTrailingComma: boolean;
  lineIndent: string;
}

function analyzeJsonCursor(text: string, offset: number): CursorAnalysis {
  const safeOffset = Math.max(0, Math.min(offset, text.length));
  const stack: ContainerFrame[] = [];

  let i = 0;
  let inString = false;
  let strStart = 0;
  let lastStringValue = "";
  let inLineComment = false;
  let inBlockComment = false;

  while (i < safeOffset) {
    const ch = text[i];
    const nxt = text[i + 1] || "";

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && nxt === "/") {
        inBlockComment = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    if (inString) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === '"') {
        inString = false;
        lastStringValue = text.slice(strStart + 1, i);
        const top = stack[stack.length - 1];
        if (top && top.kind === "object" && top.expecting === "key") {
          top.currentKey = lastStringValue;
          top.keys.add(lastStringValue);
          top.expecting = "colon";
        }
      }
      i += 1;
      continue;
    }

    if (ch === "/" && nxt === "/") {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === "/" && nxt === "*") {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === '"') {
      inString = true;
      strStart = i;
      i += 1;
      continue;
    }
    if (ch === "{") {
      stack.push({
        kind: "object",
        keys: new Set<string>(),
        expecting: "key",
        currentKey: null,
        arrayIndex: 0,
      });
      i += 1;
      continue;
    }
    if (ch === "[") {
      stack.push({
        kind: "array",
        keys: new Set<string>(),
        expecting: "value",
        currentKey: null,
        arrayIndex: 0,
      });
      i += 1;
      continue;
    }
    if (ch === "}" || ch === "]") {
      stack.pop();
      const parent = stack[stack.length - 1];
      if (parent && parent.kind === "object" && parent.expecting === "value") {
        parent.expecting = "key";
      }
      i += 1;
      continue;
    }
    if (ch === ":") {
      const top = stack[stack.length - 1];
      if (top && top.kind === "object") {
        top.expecting = "value";
      }
      i += 1;
      continue;
    }
    if (ch === ",") {
      const top = stack[stack.length - 1];
      if (top) {
        if (top.kind === "object") {
          top.expecting = "key";
          top.currentKey = null;
        } else {
          top.arrayIndex += 1;
        }
      }
      i += 1;
      continue;
    }
    i += 1;
  }

  // Also scan forward inside the current object to collect sibling keys after cursor
  const top = stack[stack.length - 1];
  const existingKeys = new Set<string>(top ? top.keys : []);
  if (top && top.kind === "object") {
    let depth = 0;
    let fInStr = inString;
    let fStrStart = strStart;
    for (let j = safeOffset; j < text.length; j++) {
      const ch = text[j];
      if (fInStr) {
        if (ch === "\\") {
          j += 1;
          continue;
        }
        if (ch === '"') {
          fInStr = false;
          if (depth === 0) {
            // Check if followed by colon -> sibling key
            let k = j + 1;
            while (k < text.length && /\s/.test(text[k])) k++;
            if (text[k] === ":") {
              const foundKey = text.slice(fStrStart + 1, j);
              if (foundKey) existingKeys.add(foundKey);
            }
          }
        }
        continue;
      }
      if (ch === '"') {
        fInStr = true;
        fStrStart = j;
      } else if (ch === "{" || ch === "[") {
        depth += 1;
      } else if (ch === "}" || ch === "]") {
        if (depth === 0) break;
        depth -= 1;
      }
    }
  }

  // Build JSON path from stack
  const path: Array<string | number> = [];
  for (let idx = 0; idx < stack.length; idx++) {
    const frame = stack[idx];
    const isLast = idx === stack.length - 1;
    if (frame.kind === "object") {
      if (!isLast && frame.currentKey !== null) {
        path.push(frame.currentKey);
      } else if (isLast && frame.expecting === "value" && frame.currentKey !== null) {
        path.push(frame.currentKey);
      }
    } else {
      path.push(frame.arrayIndex);
    }
  }

  // Determine replaceStart / replaceEnd and prefix
  let replaceStart = safeOffset;
  let replaceEnd = safeOffset;
  let prefix = "";

  if (inString) {
    replaceStart = strStart;
    // Find closing quote on same line if any
    let endQ = safeOffset;
    while (endQ < text.length && text[endQ] !== "\n" && text[endQ] !== '"') {
      if (text[endQ] === "\\") endQ += 2;
      else endQ += 1;
    }
    replaceEnd = text[endQ] === '"' ? endQ + 1 : safeOffset;
    prefix = text.slice(strStart + 1, safeOffset);
  } else {
    let s = safeOffset;
    while (s > 0 && /[A-Za-z0-9_$-]/.test(text[s - 1])) s -= 1;
    let e = safeOffset;
    while (e < text.length && /[A-Za-z0-9_$-]/.test(text[e])) e += 1;
    replaceStart = s;
    replaceEnd = e;
    prefix = text.slice(s, safeOffset);
  }

  // Current line indent
  const lineStart = text.lastIndexOf("\n", Math.max(0, safeOffset - 1)) + 1;
  const indentMatch = text.slice(lineStart, safeOffset).match(/^[ \t]*/);
  const lineIndent = indentMatch ? indentMatch[0] : "  ";

  // Check if next non-whitespace char after replaceEnd is another property/value (needs trailing comma)
  let afterIdx = replaceEnd;
  while (afterIdx < text.length && /\s/.test(text[afterIdx])) afterIdx += 1;
  const nextChar = text[afterIdx] || "";
  const needsTrailingComma =
    Boolean(nextChar) && nextChar !== "," && nextChar !== "}" && nextChar !== "]" && nextChar !== ":";

  // Check previous non-whitespace char before replaceStart (needs leading comma if missing)
  let beforeIdx = replaceStart - 1;
  while (beforeIdx >= 0 && /\s/.test(text[beforeIdx])) beforeIdx -= 1;
  const prevChar = beforeIdx >= 0 ? text[beforeIdx] : "";
  const needsLeadingComma =
    Boolean(prevChar) &&
    prevChar !== "{" &&
    prevChar !== "[" &&
    prevChar !== "," &&
    prevChar !== ":";

  let context: "key" | "value" | "none" = "none";
  if (!top) {
    context = "none";
  } else if (top.kind === "object") {
    context = top.expecting === "value" ? "value" : "key";
  } else {
    context = "value";
  }

  return {
    path,
    context,
    existingKeys,
    inString,
    prefix,
    replaceStart,
    replaceEnd,
    needsLeadingComma,
    needsTrailingComma,
    lineIndent,
  };
}

/* ============================================================================
 * 3. Generate VS Code-Style Completions
 * ========================================================================== */
function buildPropertyInsert(
  key: string,
  propSchema: JsonSchemaNode,
  root: JsonSchemaNode,
  analysis: CursorAnalysis
): { insertText: string; cursorOffset: number; typeLabel: string } {
  const { enums, types } = collectEnumsAndTypes(root, propSchema);
  const commaAfter = analysis.needsTrailingComma ? "," : "";
  const commaBefore = analysis.needsLeadingComma ? ", " : "";
  const indent = analysis.lineIndent || "  ";

  // If the user is editing an existing key that already has `: ...` after it, just replace the key name
  let afterIdx = analysis.replaceEnd;
  while (afterIdx < 100000 && afterIdx >= 0) break;
  const firstType = Array.from(types)[0] || (propSchema.properties ? "object" : propSchema.items ? "array" : "string");

  let valStr = '""';
  let cursorInsideVal = 1; // offset inside valStr

  if (propSchema.default !== undefined) {
    valStr = JSON.stringify(propSchema.default);
    cursorInsideVal =
      typeof propSchema.default === "string" ? valStr.length - 1 : valStr.length;
  } else if (enums.length > 0) {
    valStr = JSON.stringify(enums[0]);
    cursorInsideVal =
      typeof enums[0] === "string" ? valStr.length - 1 : valStr.length;
  } else if (firstType === "boolean") {
    valStr = "true";
    cursorInsideVal = valStr.length;
  } else if (firstType === "number" || firstType === "integer") {
    valStr = "0";
    cursorInsideVal = valStr.length;
  } else if (firstType === "object") {
    valStr = `{\n${indent}  \n${indent}}`;
    cursorInsideVal = indent.length + 4;
  } else if (firstType === "array") {
    valStr = `[\n${indent}  \n${indent}]`;
    cursorInsideVal = indent.length + 4;
  }

  const head = `${commaBefore}${JSON.stringify(key)}: `;
  const insertText = `${head}${valStr}${commaAfter}`;
  const cursorOffset = head.length + cursorInsideVal;

  const typeLabel =
    enums.length > 0
      ? `enum (${enums.length})`
      : Array.from(types).join(" | ") || firstType;

  return { insertText, cursorOffset, typeLabel };
}

export function getJsonCompletions(
  text: string,
  offset: number,
  rootSchema: JsonSchemaNode | null
): JsonCompletionItem[] {
  if (!rootSchema) return [];
  const analysis = analyzeJsonCursor(text, offset);
  if (analysis.context === "none") return [];

  const targetNode = walkSchemaPath(rootSchema, analysis.path);
  if (!targetNode) return [];

  const q = analysis.prefix.trim().toLowerCase();
  const items: JsonCompletionItem[] = [];

  if (analysis.context === "key") {
    // Check if there is already a colon right after replaceEnd (renaming an existing key)
    let after = analysis.replaceEnd;
    while (after < text.length && /\s/.test(text[after])) after += 1;
    const hasColonAfter = text[after] === ":";

    const { properties, required } = collectProperties(rootSchema, targetNode);
    for (const [key, rawProp] of Object.entries(properties)) {
      if (q && !key.toLowerCase().includes(q)) continue;
      // Skip keys already defined elsewhere in this object (unless user is currently typing that key)
      if (analysis.existingKeys.has(key) && key.toLowerCase() !== q) {
        continue;
      }

      const prop = resolveSchemaNode(rootSchema, rawProp) || rawProp;
      const built = buildPropertyInsert(key, prop, rootSchema, analysis);
      const keyOnlyInsert = JSON.stringify(key);

      items.push({
        label: key,
        kind: "property",
        typeLabel: built.typeLabel,
        description: prop.description || prop.markdownDescription || "",
        required: required.has(key),
        insertText: hasColonAfter ? keyOnlyInsert : built.insertText,
        cursorOffset: hasColonAfter ? keyOnlyInsert.length : built.cursorOffset,
        replaceStart: analysis.replaceStart,
        replaceEnd: analysis.replaceEnd,
      });
    }

    // Prioritize required + prefix matches
    items.sort((a, b) => {
      const aStarts = q && a.label.toLowerCase().startsWith(q) ? 1 : 0;
      const bStarts = q && b.label.toLowerCase().startsWith(q) ? 1 : 0;
      if (aStarts !== bStarts) return bStarts - aStarts;
      if (Boolean(a.required) !== Boolean(b.required)) {
        return a.required ? -1 : 1;
      }
      return a.label.localeCompare(b.label);
    });

    return items.slice(0, 40);
  }

  // Value context
  const { enums, types, description } = collectEnumsAndTypes(
    rootSchema,
    targetNode
  );
  const commaAfter = analysis.needsTrailingComma ? "," : "";
  const indent = analysis.lineIndent || "  ";

  for (const val of enums) {
    const formatted = JSON.stringify(val);
    const plain = String(val);
    if (q && !plain.toLowerCase().includes(q)) continue;
    items.push({
      label: formatted,
      kind: "enum",
      typeLabel: typeof val,
      description: description || "Allowed schema value",
      insertText: `${formatted}${commaAfter}`,
      cursorOffset: formatted.length,
      replaceStart: analysis.replaceStart,
      replaceEnd: analysis.replaceEnd,
    });
  }

  if (types.has("boolean")) {
    for (const b of ["true", "false"]) {
      if (q && !b.includes(q)) continue;
      items.push({
        label: b,
        kind: "boolean",
        typeLabel: "boolean",
        description: description || "Boolean value",
        insertText: `${b}${commaAfter}`,
        cursorOffset: b.length,
        replaceStart: analysis.replaceStart,
        replaceEnd: analysis.replaceEnd,
      });
    }
  }

  if (types.has("null") && (!q || "null".includes(q))) {
    items.push({
      label: "null",
      kind: "value",
      typeLabel: "null",
      description: "Null value",
      insertText: `null${commaAfter}`,
      cursorOffset: 4,
      replaceStart: analysis.replaceStart,
      replaceEnd: analysis.replaceEnd,
    });
  }

  if ((types.has("object") || targetNode.properties) && !analysis.inString && !q) {
    const objSnippet = `{\n${indent}  \n${indent}}${commaAfter}`;
    items.push({
      label: "{ ... }",
      kind: "snippet",
      typeLabel: "object",
      description: description || "Insert JSON object",
      insertText: objSnippet,
      cursorOffset: indent.length + 4,
      replaceStart: analysis.replaceStart,
      replaceEnd: analysis.replaceEnd,
    });
  }

  if ((types.has("array") || targetNode.items) && !analysis.inString && !q) {
    const arrSnippet = `[\n${indent}  \n${indent}]${commaAfter}`;
    items.push({
      label: "[ ... ]",
      kind: "snippet",
      typeLabel: "array",
      description: description || "Insert JSON array",
      insertText: arrSnippet,
      cursorOffset: indent.length + 4,
      replaceStart: analysis.replaceStart,
      replaceEnd: analysis.replaceEnd,
    });
  }

  return items.slice(0, 35);
}

/* ============================================================================
 * 4. JSON Syntax + Schema Validation Diagnostics
 * ========================================================================== */
function findKeyLine(text: string, key: string): number {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const target = `"${key}"`;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(target)) return i + 1;
  }
  return 1;
}

function validateNodeRecursive(
  val: unknown,
  schema: JsonSchemaNode,
  root: JsonSchemaNode,
  text: string,
  pathLabel: string,
  out: JsonDiagnostic[],
  depth = 0
): void {
  if (depth > 6 || out.length >= 25) return;
  const r = resolveSchemaNode(root, schema);
  if (!r) return;

  const { enums, types } = collectEnumsAndTypes(root, r);
  const actualType =
    val === null
      ? "null"
      : Array.isArray(val)
        ? "array"
        : typeof val;

  if (types.size > 0) {
    const ok =
      types.has(actualType) ||
      (actualType === "number" && types.has("integer") && Number.isInteger(val));
    if (!ok) {
      out.push({
        line: pathLabel ? findKeyLine(text, pathLabel.split(".").pop() || "") : 1,
        col: 1,
        severity: "warning",
        message: `"${pathLabel || "root"}": expected ${Array.from(types).join(" | ")}, got ${actualType}.`,
      });
      return;
    }
  }

  if (enums.length > 0 && actualType !== "object" && actualType !== "array") {
    const matched = enums.some((e) => e === val);
    if (!matched) {
      const preview = enums
        .slice(0, 6)
        .map((e) => JSON.stringify(e))
        .join(", ");
      out.push({
        line: pathLabel ? findKeyLine(text, pathLabel.split(".").pop() || "") : 1,
        col: 1,
        severity: "warning",
        message: `"${pathLabel || "value"}": ${JSON.stringify(val)} is not in allowed values (${preview}${enums.length > 6 ? ", ..." : ""}).`,
      });
    }
  }

  if (actualType === "object" && val !== null) {
    const obj = val as Record<string, unknown>;
    const { properties, required } = collectProperties(root, r);

    for (const reqKey of required) {
      if (!(reqKey in obj)) {
        out.push({
          line: pathLabel ? findKeyLine(text, pathLabel.split(".").pop() || "") : 1,
          col: 1,
          severity: "warning",
          message: `Missing required property "${reqKey}"${pathLabel ? ` in ${pathLabel}` : ""}.`,
        });
      }
    }

    for (const [k, v] of Object.entries(obj)) {
      if (k === "$schema") continue;
      const nextLabel = pathLabel ? `${pathLabel}.${k}` : k;
      if (properties[k]) {
        validateNodeRecursive(v, properties[k], root, text, nextLabel, out, depth + 1);
      } else if (r.additionalProperties === false) {
        out.push({
          line: findKeyLine(text, k),
          col: 1,
          severity: "warning",
          message: `Unknown property "${k}" is not allowed by schema.`,
        });
      } else if (
        r.additionalProperties &&
        typeof r.additionalProperties === "object"
      ) {
        validateNodeRecursive(
          v,
          r.additionalProperties,
          root,
          text,
          nextLabel,
          out,
          depth + 1
        );
      }
    }
  } else if (actualType === "array" && Array.isArray(val) && r.items) {
    const itemSchema = Array.isArray(r.items) ? r.items[0] : r.items;
    if (itemSchema) {
      val.slice(0, 12).forEach((el, idx) => {
        validateNodeRecursive(
          el,
          itemSchema,
          root,
          text,
          `${pathLabel}[${idx}]`,
          out,
          depth + 1
        );
      });
    }
  }
}

export function validateJsonWithSchema(
  text: string,
  rootSchema: JsonSchemaNode | null
): JsonDiagnostic[] {
  if (!text.trim()) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON syntax.";
    let line = 1;
    let col = 1;
    const posMatch = msg.match(/position\s+(\d+)/i);
    if (posMatch) {
      const idx = Math.min(text.length, Number(posMatch[1]));
      const before = text.slice(0, idx).replace(/\r\n/g, "\n");
      const lines = before.split("\n");
      line = lines.length;
      col = (lines[lines.length - 1] || "").length + 1;
    } else {
      const lcMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
      if (lcMatch) {
        line = Number(lcMatch[1]) || 1;
        col = Number(lcMatch[2]) || 1;
      }
    }
    return [{ line, col, severity: "error", message: msg }];
  }

  if (!rootSchema) return [];
  const diagnostics: JsonDiagnostic[] = [];
  validateNodeRecursive(parsed, rootSchema, rootSchema, text, "", diagnostics);
  return diagnostics;
}
