import { useEffect, useRef, useState } from "react";
import {
  formatTranscriptMarkdown,
  parseTranscriptCopyOptions,
  TRANSCRIPT_COPY_STORAGE_KEY,
  type TranscriptCopyBlock,
  type TranscriptCopyOptions,
} from "@applaud/shared";

const iconClass =
  "p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-lg transition-colors";

function ClipboardIcon({ copied }: { copied: boolean }): JSX.Element {
  if (copied) {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CopyMarkdownButton({
  text,
  label = "Copy as markdown",
}: {
  text: string;
  label?: string;
}): JSX.Element {
  const [copied, setCopied] = useState(false);
  const copy = async (): Promise<void> => {
    if (!(await writeClipboard(text))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button
      type="button"
      className={iconClass}
      title={copied ? "Copied" : label}
      aria-label={copied ? "Copied" : label}
      onClick={() => void copy()}
    >
      <ClipboardIcon copied={copied} />
    </button>
  );
}

function loadCopyOptions(): TranscriptCopyOptions {
  try {
    const raw = localStorage.getItem(TRANSCRIPT_COPY_STORAGE_KEY);
    return parseTranscriptCopyOptions(raw ? JSON.parse(raw) : null);
  } catch {
    return parseTranscriptCopyOptions(null);
  }
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}): JSX.Element {
  return (
    <label className="flex items-center justify-between gap-4 text-sm text-on-surface cursor-pointer">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 rounded-full transition-colors ${
          checked ? "bg-primary" : "bg-outline-variant"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-on-primary shadow transition-transform ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </button>
    </label>
  );
}

export function TranscriptCopyButton({
  blocks,
  rawText,
}: {
  blocks: TranscriptCopyBlock[];
  rawText: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [opts, setOpts] = useState<TranscriptCopyOptions>(loadCopyOptions);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(TRANSCRIPT_COPY_STORAGE_KEY, JSON.stringify(opts));
    } catch {
      /* ignore quota / private mode */
    }
  }, [opts]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const markdown = blocks.length > 0 ? formatTranscriptMarkdown(blocks, opts) : rawText;

  const copy = async (): Promise<void> => {
    if (!(await writeClipboard(markdown))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div ref={rootRef} className="relative flex items-center">
      <button
        type="button"
        className={iconClass}
        title={copied ? "Copied" : "Copy as markdown"}
        aria-label={copied ? "Copied" : "Copy transcript as markdown"}
        onClick={() => void copy()}
      >
        <ClipboardIcon copied={copied} />
      </button>
      <button
        type="button"
        className={iconClass}
        title="Copy options"
        aria-label="Transcript copy options"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-2 w-56 rounded-xl border border-outline-variant/30 bg-surface-container-high p-3 shadow-lg space-y-3">
          <p className="text-[10px] font-label uppercase tracking-widest text-on-surface-variant">Copy as markdown</p>
          <ToggleRow
            label="Speakers"
            checked={opts.speakers}
            onChange={(speakers) => setOpts((o) => ({ ...o, speakers }))}
          />
          <ToggleRow
            label="Timestamps"
            checked={opts.timestamps}
            onChange={(timestamps) => setOpts((o) => ({ ...o, timestamps }))}
          />
        </div>
      )}
    </div>
  );
}
