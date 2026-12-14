"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Braces,
  Check,
  ChevronDown,
  FileCode2,
  Link2,
  Loader2,
  Plus,
  Replace,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  slugifySchema,
  type JsonSchemaNode,
  type JsonSchemaPreset,
} from "@/lib/json-schema-catalog";

export function JsonSchemaPopover({
  presets,
  activePreset,
  inlineSchemaUrl,
  loadingRemote,
  filePath,
  disabled = false,
  onSelectPreset,
  onClearSchema,
  onReplaceDefaultJson,
  onInsertSchemaKey,
  onAddCustomPreset,
  onDeleteCustomPreset,
}: {
  presets: JsonSchemaPreset[];
  activePreset: JsonSchemaPreset | null;
  inlineSchemaUrl: string | null;
  loadingRemote: boolean;
  filePath: string;
  disabled?: boolean;
  onSelectPreset: (preset: JsonSchemaPreset) => void;
  onClearSchema: () => void;
  onReplaceDefaultJson: (preset: JsonSchemaPreset) => void;
  onInsertSchemaKey: (schemaUrl: string) => void;
  onAddCustomPreset: (preset: JsonSchemaPreset) => void;
  onDeleteCustomPreset: (slug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  // Add custom schema form
  const [newName, setNewName] = useState("");
  const [newFileMatch, setNewFileMatch] = useState(
    (filePath.split("/").pop() || "custom.json").trim()
  );
  const [newSchemaUrl, setNewSchemaUrl] = useState("");
  const [newInlineSchema, setNewInlineSchema] = useState("");
  const [newDefaultJson, setNewDefaultJson] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const width = Math.min(370, window.innerWidth - 20);
    const left = Math.max(
      10,
      Math.min(rect.left, window.innerWidth - width - 10)
    );
    const top = Math.min(rect.bottom + 8, window.innerHeight - 240);
    setCoords({ top, left, width });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || panelRef.current?.contains(t)) {
        return;
      }
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return presets;
    return presets.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.fileMatch.some((m) => m.toLowerCase().includes(q))
    );
  }, [presets, query]);

  async function handleSaveCustom(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const name = newName.trim();
    const matches = newFileMatch
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const schemaUrl = newSchemaUrl.trim();
    const inlineRaw = newInlineSchema.trim();
    const defaultRaw = newDefaultJson.trim();

    if (name.length < 2) {
      setFormError("Enter a schema name (at least 2 characters).");
      return;
    }
    if (matches.length === 0) {
      setFormError("Enter at least one filename (e.g. my-config.json).");
      return;
    }
    if (!schemaUrl && !inlineRaw) {
      setFormError("Enter a Schema URL (https://...) or paste a JSON Schema object.");
      return;
    }

    let parsedInline: JsonSchemaNode | null = null;
    if (inlineRaw) {
      try {
        const obj = JSON.parse(inlineRaw);
        if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
          throw new Error("Schema must be a JSON object.");
        }
        parsedInline = obj as JsonSchemaNode;
      } catch (err) {
        setFormError(
          err instanceof Error ? `Invalid schema JSON: ${err.message}` : "Invalid schema JSON."
        );
        return;
      }
    }

    let formattedDefault = defaultRaw;
    if (formattedDefault) {
      try {
        formattedDefault = `${JSON.stringify(JSON.parse(formattedDefault), null, 2)}\n`;
      } catch {
        setFormError("Default JSON must be valid JSON.");
        return;
      }
    } else if (schemaUrl) {
      formattedDefault = `${JSON.stringify({ $schema: schemaUrl }, null, 2)}\n`;
    } else {
      formattedDefault = "{\n}\n";
    }

    setSaving(true);
    try {
      // Attempt cloud save to MongoDB (works when signed in); always persist locally as fallback
      let savedPreset: JsonSchemaPreset = {
        slug: `${slugifySchema(name)}-${Date.now().toString(36).slice(-4)}`,
        name,
        description: `Custom JSON Schema (${matches.join(", ")})`,
        fileMatch: matches,
        schemaUrl: schemaUrl || null,
        fallbackSchema: parsedInline,
        defaultJson: formattedDefault,
        builtin: false,
      };

      try {
        const res = await fetch("/api/schemas", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            fileMatch: matches,
            schemaUrl,
            inlineSchemaJson: inlineRaw,
            defaultJson: formattedDefault,
          }),
        });
        if (res.ok) {
          const j = await res.json();
          if (j?.schema) savedPreset = j.schema as JsonSchemaPreset;
        }
      } catch {
        /* localStorage fallback still saves it */
      }

      onAddCustomPreset(savedPreset);
      onSelectPreset(savedPreset);
      setNewName("");
      setNewSchemaUrl("");
      setNewInlineSchema("");
      setNewDefaultJson("");
      setAdding(false);
    } finally {
      setSaving(false);
    }
  }

  const badgeText = activePreset
    ? activePreset.slug
    : inlineSchemaUrl
      ? "$schema"
      : "Schema";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="JSON Schema IntelliSense, Custom Schemas & Default JSON"
        className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 font-bold transition ${
          activePreset || inlineSchemaUrl
            ? "border-blue-500/45 bg-blue-500/12 text-blue-400 hover:bg-blue-600 hover:text-white"
            : "gb-inset gb-text-secondary hover:border-blue-500/60"
        }`}
      >
        {loadingRemote ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Braces className="h-3 w-3" />
        )}
        <span className="max-w-[96px] truncate font-mono text-[10px]">
          {badgeText}
        </span>
        <ChevronDown
          className={`h-3 w-3 opacity-70 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className="gb-card z-[1350] max-h-[75vh] overflow-y-auto rounded-2xl border-slate-700/80 shadow-[0_24px_60px_rgba(0,0,0,0.8)]"
          >
            {/* Header */}
            <div className="gb-divider flex items-center justify-between gap-2 border-b px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black">
                <Braces className="h-4 w-4 text-blue-400" />
                <span className="gb-text-primary">JSON Schemas &amp; Defaults</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setAdding((v) => !v);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[10px] font-extrabold text-white hover:bg-blue-500"
                >
                  {adding ? (
                    <>
                      <X className="h-3 w-3" />
                      Back
                    </>
                  ) : (
                    <>
                      <Plus className="h-3 w-3" />
                      Add Any
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="gb-text-muted rounded-lg p-1 hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {adding ? (
              /* Add Custom Schema Form */
              <form onSubmit={handleSaveCustom} className="space-y-2.5 p-3.5 text-xs">
                <p className="gb-text-muted text-[11px]">
                  Add any JSON Schema URL (e.g. SchemaStore) or paste a custom
                  JSON Schema object for VS Code-style suggestions.
                </p>

                {formError && (
                  <div className="flex items-start gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-400">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div>
                  <label className="gb-text-secondary mb-1 block text-[11px] font-bold">
                    Schema Name *
                  </label>
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. eslintrc.json or My API Config"
                    className="gb-input w-full rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>

                <div>
                  <label className="gb-text-secondary mb-1 block text-[11px] font-bold">
                    Filename Match (comma-separated) *
                  </label>
                  <input
                    required
                    value={newFileMatch}
                    onChange={(e) => setNewFileMatch(e.target.value)}
                    placeholder="e.g. .eslintrc.json, *.config.json"
                    className="gb-input w-full rounded-xl px-3 py-1.5 font-mono text-xs"
                  />
                </div>

                <div>
                  <label className="gb-text-secondary mb-1 block text-[11px] font-bold">
                    Schema URL (https://...)
                  </label>
                  <input
                    value={newSchemaUrl}
                    onChange={(e) => setNewSchemaUrl(e.target.value)}
                    placeholder="https://json.schemastore.org/eslintrc"
                    className="gb-input w-full rounded-xl px-3 py-1.5 font-mono text-[11px]"
                  />
                </div>

                <div>
                  <label className="gb-text-secondary mb-1 block text-[11px] font-bold">
                    Or Paste Custom JSON Schema (optional)
                  </label>
                  <textarea
                    rows={3}
                    value={newInlineSchema}
                    onChange={(e) => setNewInlineSchema(e.target.value)}
                    placeholder='{"type":"object","properties":{"mode":{"type":"string","enum":["dev","prod"]}}}'
                    className="gb-input w-full rounded-xl px-3 py-1.5 font-mono text-[11px]"
                  />
                </div>

                <div>
                  <label className="gb-text-secondary mb-1 block text-[11px] font-bold">
                    Default Starter JSON (optional — for Replace by Default)
                  </label>
                  <textarea
                    rows={3}
                    value={newDefaultJson}
                    onChange={(e) => setNewDefaultJson(e.target.value)}
                    placeholder='{
  "mode": "prod"
}'
                    className="gb-input w-full rounded-xl px-3 py-1.5 font-mono text-[11px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500 disabled:opacity-45"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Save &amp; Activate Schema
                </button>
              </form>
            ) : (
              /* Active Schema Actions + Predefined/Custom List */
              <div className="space-y-2.5 p-2.5">
                {activePreset && (
                  <div className="gb-inset space-y-2 rounded-xl border border-blue-500/35 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="gb-text-primary truncate text-xs font-extrabold">
                          Active: {activePreset.name}
                        </div>
                        <p className="gb-text-muted mt-0.5 text-[10px] leading-snug">
                          {activePreset.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClearSchema();
                          setOpen(false);
                        }}
                        className="gb-text-muted shrink-0 cursor-pointer text-[10px] font-bold hover:text-rose-400"
                      >
                        Off
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onReplaceDefaultJson(activePreset);
                          setOpen(false);
                        }}
                        className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-500"
                      >
                        <Replace className="h-3 w-3" />
                        Replace with Default JSON
                      </button>

                      {activePreset.schemaUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            onInsertSchemaKey(activePreset.schemaUrl!);
                            setOpen(false);
                          }}
                          title="Add $schema field at top without overwriting existing keys"
                          className="gb-card gb-text-primary inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold hover:border-blue-500"
                        >
                          <Link2 className="h-3 w-3 text-blue-400" />
                          Insert $schema
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="relative">
                  <Search className="gb-text-muted pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter vercel.json, tsconfig.json, eas..."
                    className="gb-input w-full rounded-xl py-1.5 pl-8 pr-7 text-xs"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="gb-text-muted absolute right-2 top-1.5"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-60 space-y-1 overflow-y-auto pr-0.5">
                  {filtered.map((preset) => {
                    const isSelected = activePreset?.slug === preset.slug;
                    return (
                      <div
                        key={preset.slug}
                        className={`gb-row flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition ${
                          isSelected
                            ? "bg-blue-500/15 ring-1 ring-inset ring-blue-500/40"
                            : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectPreset(preset)}
                          className="min-w-0 flex-1 cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                            <span className="gb-text-primary truncate text-xs font-bold">
                              {preset.name}
                            </span>
                            {!preset.builtin && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-400">
                                Custom
                              </span>
                            )}
                          </div>
                          <div className="gb-text-muted truncate pl-5 font-mono text-[10px]">
                            {preset.fileMatch.join(", ")}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            title={`Replace editor with default ${preset.name}`}
                            onClick={() => {
                              onSelectPreset(preset);
                              onReplaceDefaultJson(preset);
                              setOpen(false);
                            }}
                            className="gb-inset gb-text-secondary cursor-pointer rounded-lg px-2 py-1 text-[10px] font-bold hover:border-emerald-500 hover:text-emerald-400"
                          >
                            Default
                          </button>

                          {!preset.builtin && (
                            <button
                              type="button"
                              title="Delete custom schema"
                              onClick={() => onDeleteCustomPreset(preset.slug)}
                              className="cursor-pointer rounded-lg p-1 text-rose-400 hover:bg-rose-500/15"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}

                          {isSelected && (
                            <Check className="h-3.5 w-3.5 text-blue-400" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {filtered.length === 0 && (
                    <div className="gb-text-muted py-6 text-center text-[11px]">
                      No matching schemas. Click <strong>Add Any</strong> above
                      to register your own.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
