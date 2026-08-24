import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, MessageSquarePlus, MessageSquareText, Star, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { LinkRecord } from "../types";
import { SiteFavicon } from "./SiteFavicon";

interface LinkRowProps {
  link: LinkRecord;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onCopy: () => void;
  onFavorite: () => void;
  onDelete: () => void;
  onNoteSave: (note: string) => Promise<void>;
}

export function LinkRow({ link, index, selected, onSelect, onOpen, onCopy, onFavorite, onDelete, onNoteSave }: LinkRowProps) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [draft, setDraft] = useState(link.note);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!noteOpen) setDraft(link.note);
  }, [link.note, noteOpen]);

  useEffect(() => {
    if (noteOpen) textareaRef.current?.focus();
  }, [noteOpen]);

  async function saveNote() {
    if (saving) return;
    setSaving(true);
    try {
      await onNoteSave(draft);
      setNoteOpen(false);
    } finally {
      setSaving(false);
    }
  }

  function cancelNote() {
    setDraft(link.note);
    setNoteOpen(false);
  }

  return (
    <motion.article
      className={`link-row${selected ? " selected" : ""}`}
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
      onMouseEnter={onSelect}
      onClick={onSelect}
      onDoubleClick={onOpen}
      aria-selected={selected}
    >
      <span className="row-index">{index}</span>
      <span className="source-icon">
        <SiteFavicon hostname={link.hostname} preferredUrl={link.faviconUrl} size={22} className="site-favicon" />
      </span>
      <span className="link-copy">
        <span className="link-title" title={link.title}>{link.title}</span>
        <span className="link-domain">{link.hostname} · {link.contentType}</span>
      </span>
      <button
        className={`note-toggle${link.note ? " has-note" : ""}${noteOpen ? " active" : ""}`}
        type="button"
        onClick={(event) => { event.stopPropagation(); setNoteOpen((open) => !open); }}
        title={link.note ? "Edit note" : "Add note"}
        aria-label={`${link.note ? "Edit" : "Add"} note for ${link.title}`}
        aria-expanded={noteOpen}
      >
        {link.note ? <MessageSquareText size={15} /> : <MessageSquarePlus size={16} />}
      </button>
      <span className="row-actions">
        <button className="row-action" type="button" onClick={(event) => { event.stopPropagation(); onOpen(); }} title="Open link" aria-label={`Open ${link.title}`}>
          <ExternalLink size={15} />
        </button>
        <button className="row-action" type="button" onClick={(event) => { event.stopPropagation(); onCopy(); }} title="Copy link" aria-label={`Copy ${link.title}`}>
          <Copy size={15} />
        </button>
        <button className={`row-action${link.isFavorite ? " favorite" : ""}`} type="button" onClick={(event) => { event.stopPropagation(); onFavorite(); }} title="Favorite link" aria-label={`${link.isFavorite ? "Remove" : "Add"} favorite ${link.title}`}>
          <Star size={15} fill={link.isFavorite ? "currentColor" : "none"} />
        </button>
        <button className="row-action delete" type="button" onClick={(event) => { event.stopPropagation(); onDelete(); }} title="Delete link" aria-label={`Delete ${link.title}`}>
          <Trash2 size={15} />
        </button>
      </span>
      <AnimatePresence initial={false}>
        {noteOpen ? (
          <motion.div
            className="link-note-editor"
            initial={{ height: 0, opacity: 0, y: -4 }}
            animate={{ height: "auto", opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: -4 }}
            transition={{ duration: 0.15, ease: [0.2, 0.8, 0.2, 1] }}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <div className="note-editor-header">
              <span>Note</span>
              <small>{draft.length}/600</small>
            </div>
            <textarea
              ref={textareaRef}
              value={draft}
              maxLength={600}
              rows={3}
              placeholder="Add a reminder about this link..."
              aria-label={`Note for ${link.title}`}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Escape") cancelNote();
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void saveNote();
              }}
            />
            <div className="note-editor-actions">
              <button type="button" onClick={cancelNote} title="Cancel note" aria-label="Cancel note">
                <X size={15} />
              </button>
              <button className="save-note" type="button" onClick={() => void saveNote()} disabled={saving} title="Save note" aria-label="Save note">
                <Check size={15} />
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.article>
  );
}
