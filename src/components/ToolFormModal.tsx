"use client";

import { useMutation } from "convex/react";
import { Loader2, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  extractErrorMessage,
  TOOL_CATEGORY_OPTIONS,
  TOOL_CONDITION_OPTIONS,
  type ToolCategory,
  type ToolCondition,
} from "@/lib/constants";
import { Modal } from "./Modal";

interface EditableTool {
  _id: Id<"tools">;
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

export function ToolFormModal({
  open,
  editingTool,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingTool: EditableTool | null;
  onClose: () => void;
  onSaved: (message: string, tone?: "success" | "error") => void;
}) {
  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);

  const titleId = useId();
  const nameId = useId();
  const categoryId = useId();
  const conditionId = useId();
  const descId = useId();
  const errorId = useId();

  const nameRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);

  const [name, setName] = useState("");
  const [category, setCategory] = useState<ToolCategory>("power_tools");
  const [condition, setCondition] = useState<ToolCondition>("good");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<"name" | "description" | null>(
    null
  );

  useEffect(() => {
    if (!open) return;
    if (editingTool) {
      setName(editingTool.name);
      setCategory(editingTool.category);
      setCondition(editingTool.condition);
      setDescription(editingTool.description);
    } else {
      setName("");
      setCategory("power_tools");
      setCondition("good");
      setDescription("");
    }
    setError(null);
    setInvalidField(null);
  }, [open, editingTool]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setError("Tool name must be between 2 and 80 characters.");
      setInvalidField("name");
      nameRef.current?.focus();
      return;
    }
    if (trimmedDesc.length < 5 || trimmedDesc.length > 500) {
      setError("Description must be between 5 and 500 characters.");
      setInvalidField("description");
      descRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    setInvalidField(null);
    try {
      if (editingTool) {
        await updateTool({
          toolId: editingTool._id,
          name: trimmedName,
          category,
          condition,
          description: trimmedDesc,
        });
        onSaved("Tool listing updated.");
      } else {
        await createTool({
          name: trimmedName,
          category,
          condition,
          description: trimmedDesc,
        });
        onSaved("Tool listed for your neighbors.");
      }
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} busy={submitting} labelledBy={titleId} onClose={onClose}>
      <div className="flex items-center justify-between mb-5">
        <h2
          id={titleId}
          className="text-[17px] font-semibold tracking-[-0.02em] text-ink text-balance"
        >
          {editingTool ? "Edit tool listing" : "List a tool"}
        </h2>
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close modal"
          className="min-h-11 min-w-11 -mr-2.5 -my-2 flex items-center justify-center rounded-full text-ink-3 hover:bg-surface hover:text-ink transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.94] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
        >
          <X aria-hidden="true" strokeWidth={1.75} className="size-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor={nameId} className="text-xs font-medium text-ink">
              Tool name
            </label>
            <span className="text-[11px] text-ink-3 tabular-nums">
              {name.length}/80
            </span>
          </div>
          <input
            ref={nameRef}
            id={nameId}
            name="name"
            type="text"
            autoComplete="off"
            required
            disabled={submitting}
            minLength={2}
            maxLength={80}
            aria-invalid={invalidField === "name" || undefined}
            aria-describedby={invalidField === "name" ? errorId : undefined}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (invalidField === "name") setInvalidField(null);
            }}
            placeholder="e.g., Cordless Jigsaw…"
            className="w-full min-h-11 sm:min-h-10 px-3.5 py-2 rounded-xl bg-surface border border-transparent text-sm text-ink placeholder:text-ink-3 transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={categoryId}
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Category
            </label>
            <select
              id={categoryId}
              name="category"
              disabled={submitting}
              value={category}
              onChange={(e) => setCategory(e.target.value as ToolCategory)}
              className="w-full min-h-11 sm:min-h-10 px-3 py-2 rounded-xl bg-surface border border-transparent text-sm text-ink transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {TOOL_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor={conditionId}
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Condition
            </label>
            <select
              id={conditionId}
              name="condition"
              disabled={submitting}
              value={condition}
              onChange={(e) => setCondition(e.target.value as ToolCondition)}
              className="w-full min-h-11 sm:min-h-10 px-3 py-2 rounded-xl bg-surface border border-transparent text-sm text-ink transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {TOOL_CONDITION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor={descId} className="text-xs font-medium text-ink">
              Short description
            </label>
            <span className="text-[11px] text-ink-3 tabular-nums">
              {description.length}/500
            </span>
          </div>
          <textarea
            ref={descRef}
            id={descId}
            name="description"
            required
            disabled={submitting}
            minLength={5}
            maxLength={500}
            rows={3}
            aria-invalid={invalidField === "description" || undefined}
            aria-describedby={
              invalidField === "description" ? errorId : undefined
            }
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (invalidField === "description") setInvalidField(null);
            }}
            placeholder="Include bits, batteries, or pickup notes…"
            className="w-full px-3.5 py-2.5 rounded-xl bg-surface border border-transparent text-sm text-ink placeholder:text-ink-3 transition-[background-color,border-color,box-shadow] duration-150 ease-[var(--ease-out-quart)] focus:outline-none focus:bg-canvas focus:border-line-strong focus:ring-2 focus:ring-ring-focus/15 disabled:opacity-60 disabled:cursor-not-allowed"
          />
        </div>

        {error && (
          <p
            id={errorId}
            role="alert"
            className="ll-inline-alert text-xs text-danger bg-danger-soft rounded-xl px-3.5 py-2.5 text-pretty"
          >
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-11 sm:min-h-9 px-4 py-2 rounded-full bg-surface text-sm font-medium text-ink hover:bg-surface-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            aria-busy={submitting || undefined}
            className="min-h-11 sm:min-h-9 inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-full bg-ink text-white text-sm font-medium hover:bg-ink-hover transition-[background-color,transform,opacity] duration-150 ease-[var(--ease-out-quart)] active:scale-[0.98] disabled:opacity-55 disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring-focus cursor-pointer disabled:cursor-not-allowed"
          >
            {submitting && (
              <Loader2
                aria-hidden="true"
                strokeWidth={2}
                className="size-3.5 ll-spinner"
              />
            )}
            {submitting
              ? "Saving…"
              : editingTool
                ? "Save changes"
                : "List tool"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
