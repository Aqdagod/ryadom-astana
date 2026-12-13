import { useEffect, useRef, useState } from 'react';
import type { AdminOverview, ApiResponse, AuditEntry, Category, User, UserRole } from '../types/database';
import { Lang, TRANSLATIONS } from '../i18n/translations';
import { apiErrorText } from '../i18n/apiErrors';
import { ADMIN_PAGE_SIZE, apiClient } from '../services/apiClient';
import { formatAlmatyFullStamp } from '../utils/time';
import { ForbiddenState } from './SystemStates';

interface AdminScreenProps {
  lang: Lang;
  onGoHome: () => void;
  onBack: () => void;
  onNotify: (msg: string) => void;
}

type Editor = Pick<Category, 'name_ru' | 'name_kz' | 'is_active'> & {
  id?: string;
  icon: string;
  order: string;
};

const staffRoles = ['user', 'moderator', 'admin'] as const;
const control = 'w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm';
const secondary = 'min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-700 disabled:opacity-50';
const panel = 'app-cabinet-card border bg-white p-4';

function Pagination({ page, hasMore, setPage, lang }: {
  page: number;
  hasMore: boolean;
  setPage: (page: number) => void;
  lang: Lang;
}) {
  const t = TRANSLATIONS[lang].admin;
  if (!page && !hasMore) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-2 text-sm">
      <button className={secondary} disabled={page === 0} onClick={() => setPage(page - 1)}>{t.previousPage}</button>
      <span>{page + 1}</span>
      <button className={secondary} disabled={!hasMore} onClick={() => setPage(page + 1)}>{t.nextPage}</button>
    </div>
  );
}

export function AdminScreen({ lang, onGoHome, onBack, onNotify }: AdminScreenProps) {
  const t = TRANSLATIONS[lang].admin;
  const roles = TRANSLATIONS[lang].roles;
  const adminData = apiClient.getAdminData().data;
  const adminId = adminData?.admin.id;
  const [search, setSearch] = useState('');
  const [userPage, setUserPage] = useState(0);
  const [auditPage, setAuditPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [users, setUsers] = useState<ApiResponse<{ users: User[]; total: number }>>();
  const [audit, setAudit] = useState<ApiResponse<{ entries: AuditEntry[]; hasMore: boolean }>>();
  const [overview, setOverview] = useState<ApiResponse<AdminOverview>>();
  const [editor, setEditor] = useState<Editor>();
  const [categoryError, setCategoryError] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    if (!adminId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const result = await apiClient.getAdminUsers(search, userPage, controller.signal);
      if (!controller.signal.aborted) setUsers(result);
    }, search ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [adminId, search, userPage, revision]);

  useEffect(() => {
    if (!adminId) return;
    const controller = new AbortController();
    void apiClient.getAdminOverview(controller.signal).then((result) => {
      if (!controller.signal.aborted) setOverview(result);
    });
    return () => controller.abort();
  }, [adminId, revision]);

  useEffect(() => {
    if (!adminId) return;
    const controller = new AbortController();
    void apiClient.getAuditLog(auditPage, controller.signal).then((result) => {
      if (!controller.signal.aborted) setAudit(result);
    });
    return () => controller.abort();
  }, [adminId, auditPage, revision]);

  if (!adminData) {
    return <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-6">
      <ForbiddenState lang={lang} onHome={onGoHome} onBack={onBack} />
    </main>;
  }

  const refresh = () => {
    setAuditPage(0);
    setRevision((value) => value + 1);
  };

  const change = async (key: string, action: () => Promise<ApiResponse<unknown>>, errorMessage = onNotify) => {
    if (inFlight.current.has(key)) return false;
    inFlight.current.add(key);
    setBusy(new Set(inFlight.current));
    try {
      const result = await action();
      if (result.error) {
        errorMessage(apiErrorText(result.error, lang));
        return false;
      }
      refresh();
      return true;
    } finally {
      inFlight.current.delete(key);
      setBusy(new Set(inFlight.current));
    }
  };

  const editCategory = (category?: Category) => {
    setCategoryError('');
    setEditor(category ? {
      id: category.id,
      name_ru: category.name_ru,
      name_kz: category.name_kz,
      icon: category.custom_icon ?? '',
      order: String(category.sort_order),
      is_active: category.is_active,
    } : { name_ru: '', name_kz: '', icon: '', order: '0', is_active: true });
  };

  const submitCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editor) return;
    setCategoryError('');
    const saved = await change('category', () => apiClient.saveCategory({
      name_ru: editor.name_ru, name_kz: editor.name_kz, icon: editor.icon,
      sort_order: Number(editor.order), is_active: editor.is_active,
    }, editor.id), setCategoryError);
    if (saved) {
      setEditor(undefined);
      onNotify(t.categorySaved);
    }
  };

  const summary = overview?.data;
  return (
    <div className="motion-screen flex-1 min-h-0 flex flex-col overflow-hidden">
      <header className="app-screen-header px-5 py-3 border-b border-slate-200">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <h1 className="brand-title">{t.title}</h1>
          <button className={secondary} onClick={refresh}>{t.refresh}</button>
        </div>
      </header>
      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:px-6">
        <div className="max-w-5xl mx-auto grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <section aria-labelledby="admin-overview" className={panel + ' lg:col-span-2'}>
            <h2 id="admin-overview" className="mb-3 font-bold">{t.overview}</h2>
            {overview?.error && <p role="alert">{apiErrorText(overview.error, lang)}</p>}
            {!overview && <p role="status">{t.loading}</p>}
            {summary && <>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {([[t.userCount, summary.users], [t.eventCount, summary.events], [t.published, summary.published],
                  [t.pending, summary.pending], [t.reportCount, summary.open_reports]] as const).map(([label, count]) => (
                  <div key={label} className="rounded-xl bg-slate-50 p-3">
                    <dd className="text-lg font-bold tabular-nums">{count}</dd>
                    <dt className="text-sm text-slate-600">{label}</dt>
                  </div>
                ))}
              </dl>
              <h3 className="mt-3 text-sm font-semibold">{t.topCategories}</h3>
              {summary.top_categories.length ? <ol className="mt-1 space-y-1 text-sm">
                {summary.top_categories.map((category) => <li key={category.id} className="flex justify-between gap-2">
                  <span>{lang === 'kz' ? category.name_kz : category.name_ru}</span><span>{category.events}</span>
                </li>)}
              </ol> : <p className="text-sm text-slate-500">{t.noPublished}</p>}
              {summary.imported_approval_rate !== null &&
                <p className="mt-3 text-sm">{t.importedApproval} · {summary.imported_approval_rate}%</p>}
            </>}
          </section>
          <section aria-labelledby="admin-users" className={panel}>
            <h2 id="admin-users" className="font-bold">{t.usersTitle}</h2>
            <label className="mt-3 block text-sm font-semibold">{t.searchUsers}
              <input type="search" value={search} maxLength={100} onChange={(event) => {
                setUsers(undefined);
                setSearch(event.target.value);
                setUserPage(0);
              }} className={control + ' mt-1 font-normal'} />
            </label>
            {!users && <p role="status" className="mt-3 text-sm">{t.loading}</p>}
            {users?.error && <p role="alert" className="mt-3 text-sm text-red-700">{apiErrorText(users.error, lang)}</p>}
            {users?.data && !users.data.users.length && <p className="mt-3 text-sm">{t.noUsers}</p>}
            <ul className="mt-2 divide-y divide-slate-100">
              {users?.data?.users.map((user) => (
                <li key={user.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold break-words">{user.name}</p>
                      <p className="text-xs text-slate-600">Telegram ID {user.telegram_id}{user.is_blocked ? ' · ' + t.blocked : ''}</p>
                    </div>
                    <select aria-label={t.roleLabel + ' · ' + user.name} value={user.role}
                      disabled={busy.has(user.id) || user.id === adminId}
                      className="min-h-11 max-w-full rounded-xl border border-slate-300 px-3 text-sm"
                      onChange={(event) => {
                        const role = event.target.value as UserRole;
                        void change(user.id, () => apiClient.updateUserRole(user.id, role));
                      }}>
                      {staffRoles.map((role) => <option key={role} value={role}>{roles[role]}</option>)}
                    </select>
                  </div>
                  {user.id !== adminId && <button className={secondary + ' mt-2'} disabled={busy.has(user.id)}
                    onClick={() => void change(user.id, () => apiClient.setUserBlocked(user.id, !user.is_blocked))}>
                    {user.is_blocked ? t.unblock : t.block}
                  </button>}
                </li>
              ))}
            </ul>
            <Pagination lang={lang} page={userPage} setPage={(page) => { setUsers(undefined); setUserPage(page); }}
              hasMore={(users?.data?.total ?? 0) > (userPage + 1) * ADMIN_PAGE_SIZE} />
          </section>

          <section aria-labelledby="admin-categories" className={panel}>
            <div className="flex items-center justify-between gap-2">
              <h2 id="admin-categories" className="font-bold">{t.categoriesTitle}</h2>
              <button className={secondary} disabled={busy.has('category')} onClick={() => editCategory()}>{t.addCategory}</button>
            </div>
            {editor && <form className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3" onSubmit={(event) => void submitCategory(event)}>
              <fieldset disabled={busy.has('category')} className="space-y-2">
                <label className="block text-sm">{t.categoryRu}
                  <input className={control} value={editor.name_ru} required
                    onChange={(event) => setEditor({ ...editor, name_ru: event.target.value })} />
                </label>
                <label className="block text-sm">{t.categoryKz}
                  <input className={control} value={editor.name_kz} required
                    onChange={(event) => setEditor({ ...editor, name_kz: event.target.value })} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-sm">{t.categoryIcon}
                    <input className={control} value={editor.icon}
                      onChange={(event) => setEditor({ ...editor, icon: event.target.value })} />
                  </label>
                  <label className="text-sm">{t.categoryOrder}
                    <input className={control} type="number" min={0} max={1000000} step={1} required value={editor.order}
                      onChange={(event) => setEditor({ ...editor, order: event.target.value })} />
                  </label>
                </div>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" checked={editor.is_active}
                    onChange={(event) => setEditor({ ...editor, is_active: event.target.checked })} /> {t.categoryActive}
                </label>
                {categoryError && <p role="alert" className="text-sm text-red-700">{categoryError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="min-h-11 rounded-xl bg-indigo-600 px-3 text-sm font-semibold text-white">{t.save}</button>
                  <button type="button" className={secondary} onClick={() => setEditor(undefined)}>{t.close}</button>
                </div>
              </fieldset>
            </form>}
            <ul className="mt-2 divide-y divide-slate-100">
              {adminData.categories.map((category) => <li key={category.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <span className="break-words">{category.icon} {lang === 'kz' ? category.name_kz : category.name_ru}</span>
                  {!category.is_active && <p className="text-xs text-slate-500">{t.categoryInactive}</p>}
                </div>
                <button className={secondary} disabled={busy.has('category')} onClick={() => editCategory(category)}>{t.editCategory}</button>
              </li>)}
            </ul>
          </section>

          <section aria-labelledby="admin-audit" className={panel + ' lg:col-span-2'}>
            <h2 id="admin-audit" className="font-bold">{t.audit}</h2>
            {!audit && <p role="status" className="mt-2 text-sm">{t.loading}</p>}
            {audit?.error && <p role="alert" className="mt-2 text-sm text-red-700">{apiErrorText(audit.error, lang)}</p>}
            {audit?.data && !audit.data.entries.length && <p className="mt-2 text-sm">{t.noAudit}</p>}
            <ul className="mt-2 divide-y divide-slate-100">
              {audit?.data?.entries.map((entry) => <li key={entry.id} className="py-2 text-sm break-words">
                <p className="font-semibold">{t.auditActions[entry.action]}</p>
                <p className="text-slate-600">{entry.actor?.name ?? t.deletedAccount} · {formatAlmatyFullStamp(entry.created_at)}</p>
                <p>{entry.details.title ?? users?.data?.users.find((user) => user.id === entry.target_id)?.name ?? entry.target_id}
                  {entry.details.from && entry.details.to && ' · ' + roles[entry.details.from] + ' → ' + roles[entry.details.to]}</p>
                {entry.details.reason && <p className="whitespace-pre-wrap text-slate-600">{entry.details.reason}</p>}
              </li>)}
            </ul>
            <Pagination lang={lang} page={auditPage} setPage={(page) => { setAudit(undefined); setAuditPage(page); }}
              hasMore={audit?.data?.hasMore ?? false} />
          </section>
          {adminData.sources.length > 0 && <details className={panel + ' lg:col-span-2'}>
            <summary className="cursor-pointer font-bold">{t.channelsTitle}</summary>
            <ul className="mt-2 divide-y divide-slate-100">
              {adminData.sources.map((source) => <li key={source.id} className="flex min-h-11 items-center justify-between gap-2">
                <span>@{source.handle}</span>
                <input type="checkbox" className="sw" checked={source.is_active} aria-label={source.handle}
                  disabled={busy.has(source.id)} onChange={() => void change(source.id, () => apiClient.toggleSourceActive(source.id))} />
              </li>)}
            </ul>
          </details>}
        </div>
      </main>
    </div>
  );
}
