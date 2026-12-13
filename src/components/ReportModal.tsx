import { useRef, useState } from 'react';
import { Lang, TRANSLATIONS } from '../i18n/translations';
import type { ReportReason, ReportSubmissionResult } from '../types/database';
import { REPORT_COMMENT_LIMIT } from '../utils/eventCard';

interface ReportModalProps {
  lang: Lang;
  onClose: () => void;
  onSubmit: (reason: ReportReason, comment: string) => Promise<ReportSubmissionResult>;
}

export function ReportModal({ lang, onClose, onSubmit }: ReportModalProps) {
  const t = TRANSLATIONS[lang].detail;
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<ReportSubmissionResult>();
  const inFlight = useRef(false);
  const finished = result?.ok || result?.duplicate;
  const commentLength = [...comment.trim()].length;
  const commentInvalid = commentLength > REPORT_COMMENT_LIMIT;
  const dismiss = () => { if (!inFlight.current) onClose(); };

  const submit = async () => {
    if (!reason || inFlight.current || finished || commentInvalid) return;
    inFlight.current = true;
    setSending(true);
    setResult(undefined);
    try {
      const response = await onSubmit(reason, comment);
      if (!response.cancelled) setResult(response);
    } catch {
      setResult({ ok: false });
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return (
    <div className="app-overlay z-50 flex flex-col justify-end md:items-center md:justify-center md:p-4">
      <div className="app-sheet-shade absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={dismiss} />
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}
        role="dialog" aria-modal="true" aria-label={t.reportTitle} aria-busy={sending}
        onKeyDown={(event) => { if (event.key === 'Escape') dismiss(); }}
        data-keyboard-scroll className="app-sheet-panel motion-sheet relative w-full md:max-w-md overflow-y-auto bg-white rounded-t-[28px] md:rounded-3xl px-5 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">{t.reportTitle}</h3>
          <button type="button" onClick={dismiss} disabled={sending}
            aria-label={lang === 'kz' ? 'Жабу' : 'Закрыть'} className="tap text-slate-500 text-lg cursor-pointer">✕</button>
        </div>

        <fieldset disabled={sending || finished} className="space-y-2 mt-2">
          <legend className="sr-only">{t.reportTitle}</legend>
          {(Object.keys(t.reportReasons) as ReportReason[]).map((item) => (
            <label key={item} className={`flex min-h-11 items-center gap-2.5 p-2.5 rounded-xl border text-sm cursor-pointer ${
              reason === item ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'}`}>
              <input type="radio" name="reportReason" value={item} checked={reason === item}
                onChange={() => setReason(item)} className="accent-indigo-600" />
              {t.reportReasons[item]}
            </label>
          ))}
          <label htmlFor="report-comment" className="block text-sm font-semibold">{t.reportComment}</label>
          <textarea id="report-comment" value={comment} rows={2} aria-invalid={commentInvalid}
            onChange={(event) => setComment(event.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <p className="text-xs text-slate-500">{commentLength} / {REPORT_COMMENT_LIMIT}</p>
          {commentInvalid && <p role="alert" className="text-xs text-red-700">
            {t.reportCommentError.replace('{limit}', String(REPORT_COMMENT_LIMIT))}
          </p>}
        </fieldset>

        {result && (
          <p role={result.ok ? 'status' : 'alert'} className={`mt-3 rounded-xl p-2.5 text-sm ${
            result.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
            {result.ok ? t.reportSuccess : result.duplicate ? t.reportDuplicate : result.errorMessage ?? t.reportError}
          </p>
        )}

        {!finished && (
          <button type="submit" disabled={!reason || sending || commentInvalid}
            className="mt-3 w-full h-12 rounded-xl bg-red-600 text-white font-bold text-sm cursor-pointer hover:bg-red-700 disabled:opacity-50">
            {t.reportSubmit}
          </button>
        )}
      </form>
    </div>
  );
}
