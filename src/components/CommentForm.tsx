"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";
import { AtSign, Loader2, Mail, Send } from "lucide-react";

interface CommentFormProps {
  onSubmit: (
    content: string,
    authorName: string,
    authorEmail: string,
  ) => Promise<void>;
  submitLabel?: string;
  isSubmitting?: boolean;
  compact?: boolean;
}

const MAX_CHARS = 1000;

export function CommentForm({
  onSubmit,
  submitLabel = "发表评论",
  isSubmitting = false,
  compact = false,
}: CommentFormProps) {
  const [content, setContent] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [authorEmail, setAuthorEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const isComposingRef = useRef(false);
  const nameId = useId();
  const emailId = useId();
  const charCount = Math.min(content.length, MAX_CHARS);

  const ringCircumference = 2 * Math.PI * 6;
  const progressRatio = Math.min(1, charCount / MAX_CHARS);
  const strokeDashoffset = ringCircumference * (1 - progressRatio);
  const nearLimit = charCount > MAX_CHARS * 0.9;

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    // 中文拼音组词（composition）期间暂不硬拦未上屏字母，避免临近 1000 字时整次组词被吞
    if (isComposingRef.current || value.length <= MAX_CHARS) {
      setContent(value);
      setError(null);
    }
  };

  const submitForm = async () => {
    const clampedContent =
      content.length > MAX_CHARS ? content.slice(0, MAX_CHARS) : content;
    const trimmedContent = clampedContent.trim();
    if (!trimmedContent) {
      setError("评论内容不能为空");
      return;
    }

    if (authorEmail) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(authorEmail)) {
        setError("请输入有效的邮箱地址");
        return;
      }
    }

    try {
      await onSubmit(
        trimmedContent,
        authorName.trim() || "匿名用户",
        authorEmail.trim(),
      );
      setContent("");
      setAuthorName("");
      setAuthorEmail("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败，请稍后重试");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitForm();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      (event.metaKey || event.ctrlKey) &&
      !event.nativeEvent.isComposing &&
      !isComposingRef.current
    ) {
      event.preventDefault();
      if (!isSubmitting && content.trim()) {
        void submitForm();
      }
    }
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className={cn("annotation-deck", compact && "annotation-deck--compact")}
    >
      <div className="annotation-deck__canvas">
        <textarea
          name="content"
          value={content}
          onChange={handleContentChange}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={(event) => {
            isComposingRef.current = false;
            const committed = event.currentTarget.value;
            setContent(
              committed.length > MAX_CHARS
                ? committed.slice(0, MAX_CHARS)
                : committed,
            );
          }}
          onKeyDown={handleKeyDown}
          aria-label={compact ? "回复内容" : "评论内容"}
          placeholder="写下你的评论..."
          rows={compact ? 3 : 4}
          className="annotation-deck__textarea"
          disabled={isSubmitting}
        />
      </div>

      {error && (
        <div role="alert" className="annotation-deck__error">
          {error}
        </div>
      )}

      <div className="annotation-deck__bar">
        <div className="annotation-deck__identity">
          <div className="annotation-deck__field">
            <label htmlFor={nameId} className="sr-only">
              昵称（可选）
            </label>
            <AtSign size={13} aria-hidden="true" />
            <input
              type="text"
              id={nameId}
              name="authorName"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              placeholder="匿名用户"
              maxLength={30}
              className="annotation-deck__input"
            />
          </div>
          {!compact && (
            <div className="annotation-deck__field">
              <label htmlFor={emailId} className="sr-only">
                邮箱（可选，不公开）
              </label>
              <Mail size={13} aria-hidden="true" />
              <input
                type="email"
                id={emailId}
                name="authorEmail"
                value={authorEmail}
                onChange={(e) => setAuthorEmail(e.target.value)}
                placeholder="your@email.com"
                maxLength={100}
                className="annotation-deck__input"
              />
            </div>
          )}
        </div>

        <div className="annotation-deck__actions">
          <span className="annotation-deck__gauge" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16">
              <circle
                cx="8"
                cy="8"
                r="6"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.2"
                strokeWidth="1.6"
              />
              <circle
                cx="8"
                cy="8"
                r="6"
                fill="none"
                stroke={nearLimit ? "var(--destructive)" : "var(--brand-ink)"}
                strokeWidth="1.6"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                transform="rotate(-90 8 8)"
              />
            </svg>
          </span>
          <span
            className={cn(
              "font-mono text-[0.7rem] tabular-nums",
              nearLimit ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {charCount} / {MAX_CHARS}
          </span>

          <Button
            type="submit"
            disabled={isSubmitting || !content.trim()}
            className="min-h-11 px-4"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                提交中...
              </>
            ) : (
              <>
                <Send className="mr-1.5 size-3.5" />
                {submitLabel}
              </>
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
