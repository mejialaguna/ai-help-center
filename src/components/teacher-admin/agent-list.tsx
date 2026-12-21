'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { useRouter } from 'next/navigation';

import { fullDate } from '@/components/account-requests';
import {
  Actions,
  ErrorLine,
  FIELD,
  LABEL,
  Modal,
  SECONDARY,
  send,
  useToast,
} from '@/components/modal';
import { TeacherEmblem } from '@/components/teacher-emblem';
import { GENERAL, TEACHER_ICONS, TEACHER_TONES } from '@/lib/ai/teachers';
import type {
  TeacherIcon,
  TeacherStarter,
  TeacherTone,
} from '@/lib/ai/teachers';

/** One teacher, as the server page hands it to the browser. */
export interface AgentItem {
  id: string;
  slug: string;
  name: string;
  focus: string;
  role: string;
  steps: string[];
  rules: string[];
  example: string;
  starters: TeacherStarter[];
  keywords: string[];
  icon: TeacherIcon;
  tone: TeacherTone;
  status: 'active' | 'disabled';
  origin: 'built_in' | 'ai' | 'admin';
  version: number;
  /** Milliseconds since 1970, UTC. */
  updatedAt: number;
  updatedByName: string | null;
}

const ORIGIN = { built_in: 'Built in', ai: 'Made by AI', admin: 'Admin' };

/**
 * The Agents tab: every teacher, on or off, and an Update pop-up with all
 * of its fields. A save is a new version; old versions can be loaded back.
 */
export function AgentList({ agents }: { agents: AgentItem[] }): ReactNode {
  const [openId, setOpenId] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const open = agents.find((agent) => agent.id === openId);
  return (
    <section aria-label='Agents'>
      <div className='overflow-hidden rounded-[14px] border border-line'>
        <ul>
          {agents.map((agent) => (
            <li
              key={agent.id}
              className='flex items-center gap-4 px-6 py-4 not-first:border-t not-first:border-line max-[640px]:px-4'
            >
              <TeacherEmblem teacher={agent} size={42} />
              <div className='min-w-0 flex-1'>
                <p className='flex flex-wrap items-center gap-x-2 font-semibold text-night'>
                  {agent.name}
                  <span className='text-sm font-normal text-dim'>
                    {agent.slug}
                  </span>
                  {agent.status === 'disabled' && (
                    <span className='rounded-[18px] bg-[#f2f1f5] px-2 py-0.5 text-xs font-[550] text-[#5a5864]'>
                      Off
                    </span>
                  )}
                </p>
                <p className='text-sm [overflow-wrap:anywhere] text-[#46454f]'>
                  {agent.focus}
                </p>
                <p className='text-xs text-dim'>
                  {ORIGIN[agent.origin]} · version {agent.version} · updated{' '}
                  {fullDate(agent.updatedAt)}
                  {agent.updatedByName ? ` by ${agent.updatedByName}` : ''}
                </p>
              </div>
              <button
                type='button'
                onClick={() => setOpenId(agent.id)}
                aria-label={`Update ${agent.name}`}
                className={`${SECONDARY} min-h-10!`}
              >
                Update
              </button>
            </li>
          ))}
        </ul>
      </div>
      {open && (
        <AgentEditor
          key={open.id}
          agent={open}
          onClose={() => setOpenId(null)}
          onSaved={(name) => {
            setOpenId(null);
            showToast(`${name} saved.`);
          }}
        />
      )}
      {toast}
    </section>
  );
}

/** The editable form of a teacher: lists as one entry per line. */
interface Form {
  name: string;
  focus: string;
  role: string;
  steps: string;
  rules: string;
  example: string;
  starters: string;
  keywords: string;
  icon: TeacherIcon;
  tone: TeacherTone;
  status: 'active' | 'disabled';
}

function formOf(
  fields: Omit<
    AgentItem,
    'id' | 'slug' | 'origin' | 'version' | 'updatedAt' | 'updatedByName'
  >,
): Form {
  return {
    name: fields.name,
    focus: fields.focus,
    role: fields.role,
    steps: fields.steps.join('\n'),
    rules: fields.rules.join('\n'),
    example: fields.example,
    starters: fields.starters
      .map((starter) => `${starter.label} | ${starter.subject}`)
      .join('\n'),
    keywords: fields.keywords.join(', '),
    icon: fields.icon,
    tone: fields.tone,
    status: fields.status,
  };
}

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function bodyOf(form: Form): Record<string, unknown> {
  return {
    name: form.name,
    focus: form.focus,
    role: form.role,
    steps: lines(form.steps),
    rules: lines(form.rules),
    example: form.example,
    starters: lines(form.starters).map((line) => {
      const [label = '', ...rest] = line.split('|');
      return { label: label.trim(), subject: rest.join('|').trim() };
    }),
    keywords: form.keywords
      .split(',')
      .map((word) => word.trim())
      .filter((word) => word !== ''),
    icon: form.icon,
    tone: form.tone,
    status: form.status,
  };
}

/** A saved version, from GET /api/admin/teachers/<id>/versions. */
interface Version {
  version: number;
  fields: Record<string, unknown>;
  createdAt: number;
  createdByName: string | null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** A version's fields as a form. A field it lacks keeps the current value. */
function formFromVersion(version: Version, current: Form): Form {
  const f = version.fields;
  const text = (key: string, fallback: string): string =>
    typeof f[key] === 'string' ? f[key] : fallback;
  const starters = Array.isArray(f.starters)
    ? f.starters
        .filter(
          (item): item is { label: string; subject: string } =>
            typeof item === 'object' &&
            item !== null &&
            'label' in item &&
            'subject' in item &&
            typeof item.label === 'string' &&
            typeof item.subject === 'string',
        )
        .map((item) => `${item.label} | ${item.subject}`)
        .join('\n')
    : current.starters;
  return {
    name: text('name', current.name),
    focus: text('focus', current.focus),
    role: text('role', current.role),
    steps: Array.isArray(f.steps) ? strings(f.steps).join('\n') : current.steps,
    rules: Array.isArray(f.rules) ? strings(f.rules).join('\n') : current.rules,
    example: text('example', current.example),
    starters,
    keywords: Array.isArray(f.keywords)
      ? strings(f.keywords).join(', ')
      : current.keywords,
    icon: TEACHER_ICONS.find((icon) => icon === f.icon) ?? current.icon,
    tone: TEACHER_TONES.find((tone) => tone === f.tone) ?? current.tone,
    status: f.status === 'disabled' ? 'disabled' : 'active',
  };
}

function AgentEditor({
  agent,
  onClose,
  onSaved,
}: {
  agent: AgentItem;
  onClose: () => void;
  onSaved: (name: string) => void;
}): ReactNode {
  const router = useRouter();
  const [form, setForm] = useState<Form>(() => formOf(agent));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [picked, setPicked] = useState('');
  const general = agent.slug === GENERAL;
  // 'Show old versions' is gone once they load: focus moves to what took
  // its place (the version list, or the 'No old versions' line).
  const afterLoad = useRef<HTMLSelectElement & HTMLParagraphElement>(null);
  useEffect(() => {
    if (versions !== null) {
      afterLoad.current?.focus();
    }
  }, [versions]);

  const set =
    (key: keyof Form) =>
    (value: string): void =>
      setForm((current) => ({ ...current, [key]: value }));

  async function loadVersions(): Promise<void> {
    setError(null);
    const result = await send(`/api/admin/teachers/${agent.id}/versions`, {
      method: 'GET',
    });
    if (result.error !== null) {
      setError(result.error);
      return;
    }
    const list = result.payload?.versions;
    setVersions(Array.isArray(list) ? (list as Version[]) : []);
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    const result = await send(`/api/admin/teachers/${agent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyOf(form)),
    });
    setBusy(false);
    if (result.error !== null) {
      setError(result.error);
      return;
    }
    router.refresh();
    onSaved(form.name);
  }

  const area = `${FIELD} resize-y py-3 font-[inherit] text-[0.9375rem] leading-relaxed`;
  return (
    <Modal title={`Update ${agent.name}`} onClose={onClose} busy={busy}>
      <p className='text-sm text-dim'>
        Slug <code>{agent.slug}</code> · version {agent.version}. A save makes
        version {agent.version + 1}. The shared rules (safety, plain text, word
        limits, the quiz) are not here: every teacher keeps them.
      </p>

      <div className='mt-4 flex flex-wrap items-center gap-2.5'>
        {versions === null ? (
          <button
            type='button'
            onClick={() => void loadVersions()}
            className={`${SECONDARY} min-h-10!`}
          >
            Show old versions
          </button>
        ) : versions.length > 0 ? (
          <>
            <label htmlFor='agent-version' className='sr-only'>
              Old version
            </label>
            <select
              id='agent-version'
              ref={afterLoad}
              value={picked}
              onChange={(event) => setPicked(event.target.value)}
              className={`${FIELD} w-auto min-w-0 flex-1`}
            >
              <option value=''>Pick a version</option>
              {versions.map((version) => (
                <option key={version.version} value={String(version.version)}>
                  Version {version.version} · {fullDate(version.createdAt)}
                  {version.createdByName ? ` · ${version.createdByName}` : ''}
                </option>
              ))}
            </select>
            <button
              type='button'
              disabled={picked === ''}
              onClick={() => {
                const version = versions.find(
                  (one) => String(one.version) === picked,
                );
                if (version) {
                  setForm((current) => formFromVersion(version, current));
                }
              }}
              className={`${SECONDARY} min-h-10!`}
            >
              Load it
            </button>
          </>
        ) : (
          <p
            ref={afterLoad}
            role='status'
            tabIndex={-1}
            className='text-sm text-dim'
          >
            No old versions.
          </p>
        )}
      </div>

      <form onSubmit={(event) => void save(event)}>
        <div className='flex items-center gap-3'>
          <TeacherEmblem teacher={form} size={42} />
          <div className='grid flex-1 grid-cols-2 gap-x-3'>
            <div>
              <label htmlFor='agent-icon' className={LABEL}>
                Icon
              </label>
              <select
                id='agent-icon'
                value={form.icon}
                onChange={(event) => set('icon')(event.target.value)}
                className={FIELD}
              >
                {TEACHER_ICONS.map((icon) => (
                  <option key={icon} value={icon}>
                    {icon}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor='agent-tone' className={LABEL}>
                Colour
              </label>
              <select
                id='agent-tone'
                value={form.tone}
                onChange={(event) => set('tone')(event.target.value)}
                className={FIELD}
              >
                {TEACHER_TONES.map((tone) => (
                  <option key={tone} value={tone}>
                    {tone}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <label htmlFor='agent-name' className={LABEL}>
          Name
        </label>
        <input
          id='agent-name'
          value={form.name}
          onChange={(event) => set('name')(event.target.value)}
          required
          maxLength={30}
          className={FIELD}
        />

        <label htmlFor='agent-status' className={LABEL}>
          Status
        </label>
        <select
          id='agent-status'
          value={form.status}
          disabled={general}
          onChange={(event) => set('status')(event.target.value)}
          aria-describedby={general ? 'agent-status-note' : undefined}
          className={FIELD}
        >
          <option value='active'>On: learners can pick it</option>
          <option value='disabled'>Off: old lessons only</option>
        </select>
        {general && (
          <p id='agent-status-note' className='mt-1 text-sm text-dim'>
            General AI stays on: it teaches every lesson with no other teacher.
          </p>
        )}

        <label htmlFor='agent-focus' className={LABEL}>
          Focus (one line on the card)
        </label>
        <input
          id='agent-focus'
          value={form.focus}
          onChange={(event) => set('focus')(event.target.value)}
          required
          maxLength={100}
          className={FIELD}
        />

        <label htmlFor='agent-role' className={LABEL}>
          Role
        </label>
        <textarea
          id='agent-role'
          value={form.role}
          onChange={(event) => set('role')(event.target.value)}
          required
          rows={4}
          className={area}
        />

        <label htmlFor='agent-steps' className={LABEL}>
          Steps, in order (one a line)
        </label>
        <textarea
          id='agent-steps'
          value={form.steps}
          onChange={(event) => set('steps')(event.target.value)}
          required
          rows={7}
          className={area}
        />

        <label htmlFor='agent-rules' className={LABEL}>
          Rules (one a line)
        </label>
        <textarea
          id='agent-rules'
          value={form.rules}
          onChange={(event) => set('rules')(event.target.value)}
          required
          rows={5}
          className={area}
        />

        <label htmlFor='agent-example' className={LABEL}>
          Example reply (plain text)
        </label>
        <textarea
          id='agent-example'
          value={form.example}
          onChange={(event) => set('example')(event.target.value)}
          required
          rows={10}
          className={area}
        />

        <label htmlFor='agent-starters' className={LABEL}>
          Topic chips (Label | Subject, one a line)
        </label>
        <textarea
          id='agent-starters'
          value={form.starters}
          onChange={(event) => set('starters')(event.target.value)}
          required
          rows={3}
          className={area}
        />

        <label htmlFor='agent-keywords' className={LABEL}>
          Keywords (comma between them)
        </label>
        <input
          id='agent-keywords'
          value={form.keywords}
          onChange={(event) => set('keywords')(event.target.value)}
          aria-describedby='agent-keywords-note'
          className={FIELD}
        />
        <p id='agent-keywords-note' className='mt-1 text-sm text-dim'>
          A subject with one of these words is suggested to this teacher. Use
          words that mean this subject only.
        </p>

        <ErrorLine error={error} />
        <Actions
          busy={busy}
          label='Save'
          busyLabel='Saving…'
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
