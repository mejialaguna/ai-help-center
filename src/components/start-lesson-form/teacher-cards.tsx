'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Icon } from '@/components/icons';
import { TeacherEmblem } from '@/components/teacher-emblem';
import type { Teacher, TeacherCard } from '@/lib/ai/teachers';

/** The cards a row holds: grid-cols-6. */
const WIDE_COLUMNS = 6;

/** The cards a row holds on a narrow screen: max-[560px]:grid-cols-3. */
const NARROW_COLUMNS = 3;

/** How long an info box stays after the mouse leaves its button or itself. */
const HOVER_CLOSE_MS = 150;

/**
 * Where a card's info box opens, so it stays inside the row of cards. On a
 * wide screen a row has six cards: the left half opens to the right, the
 * right half to the left. On a narrow screen each row has three cards: the
 * first opens to the right, the middle one is centered, the last opens to
 * the left. Whole class names, so Tailwind finds them.
 */
const BOX_SIDE = {
  'left-0': 'left-0',
  'left-1': 'left-0 max-[560px]:left-1/2 max-[560px]:-translate-x-1/2',
  'left-2': 'left-0 max-[560px]:left-auto max-[560px]:right-0',
  'right-0': 'right-0 max-[560px]:right-auto max-[560px]:left-0',
  'right-1':
    'right-0 max-[560px]:right-auto max-[560px]:left-1/2 max-[560px]:-translate-x-1/2',
  'right-2': 'right-0',
};

function boxSide(index: number): string {
  const wide = index % WIDE_COLUMNS < WIDE_COLUMNS / 2 ? 'left' : 'right';
  const narrow = (index % NARROW_COLUMNS) as 0 | 1 | 2;
  return BOX_SIDE[`${wide}-${narrow}`];
}

export function TeacherCards({
  teachers,
  value,
  onChange,
  action,
}: {
  /** The teachers a learner can pick, in order. */
  teachers: TeacherCard[];
  /** Shown under the cards, such as "Request a teacher". */
  action?: ReactNode;
  value: Teacher;
  onChange: (teacher: Teacher) => void;
}): ReactNode {
  // The teacher whose info box is open. One box at a time.
  const [info, setInfo] = useState<Teacher | null>(null);
  // The mouse left the button or the box: the box closes after a moment,
  // unless the mouse comes back. The moment lets it cross the gap between
  // the button and the box.
  const [leaving, setLeaving] = useState(false);
  // What made the press that a click follows: 'mouse', 'touch' or 'pen'.
  // Null for the keyboard, which has no press.
  const pressedWith = useRef<string | null>(null);
  // True while a mouse points at an info button. A screen reader can send a
  // click as a mouse press with no pointing first: that click must still
  // open and close the box.
  const pointing = useRef(false);

  // A mouse opens the box by pointing at the button. A finger has nothing
  // to point with, and the keyboard has no pointer: they press the button.
  function show(teacher: Teacher): void {
    setLeaving(false);
    setInfo(teacher);
  }

  useEffect(() => {
    if (!leaving) {
      return;
    }
    const timer = setTimeout(() => {
      setInfo(null);
      setLeaving(false);
    }, HOVER_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  // While a box is open, Escape closes it, and so does a scroll, or a press
  // anywhere but on an info button or the box itself.
  useEffect(() => {
    if (info === null) {
      return;
    }
    const close = (): void => {
      setLeaving(false);
      setInfo(null);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        close();
      }
    };
    const onPress = (event: PointerEvent): void => {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest('[data-teacher-info]')
      ) {
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    // Scroll events do not bubble: capture hears the page and any box
    // inside it that scrolls.
    window.addEventListener('scroll', close, { capture: true, passive: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      window.removeEventListener('scroll', close, { capture: true });
    };
  }, [info]);

  return (
    <fieldset
      className='mb-8 min-w-0 max-[700px]:mb-6'
      aria-labelledby='teacher-heading'
      aria-describedby='teacher-default'
    >
      <div className='mb-4 flex flex-wrap items-center gap-x-3 gap-y-1'>
        <h2
          id='teacher-heading'
          className='font-display text-[1.625rem] leading-[1.25] font-bold tracking-[-0.035em] max-[700px]:text-[1.375rem]'
        >
          Choose a teacher
        </h2>
        <span className='text-sm text-dim'>Optional</span>
        <p
          id='teacher-default'
          className='ml-auto text-sm text-dim max-[570px]:w-full'
        >
          General AI answers by default.
        </p>
      </div>
      <div className='grid grid-cols-6 gap-2.5 max-[560px]:grid-cols-3 max-[560px]:gap-2'>
        {teachers.map((card, index) => (
          // The info button is beside the label, not in it: a press on it
          // must not pick the teacher. Below 1100px a card is too narrow for
          // the name and the button side by side, so the label keeps a strip
          // at its bottom (pb-9: the button's height, and a little room) for it.
          <div key={card.slug} className='relative'>
            <label
              title={card.focus}
              className={`relative flex h-full min-h-[119px] cursor-pointer flex-col items-center justify-center gap-3 rounded-[13px] border border-[#dcdbe5] bg-white px-0.5 text-center text-sm leading-tight font-semibold transition-colors
                hover:border-[#ec99c1] hover:bg-[#fffafd]
                has-checked:border-rose has-checked:bg-[#fff6fa] has-checked:ring-1 has-checked:ring-rose has-checked:ring-inset
                has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-rose
                max-[1100px]:min-h-[118px] max-[1100px]:gap-2 max-[1100px]:pt-2 max-[1100px]:pb-9
                max-[560px]:text-[0.8125rem]`}
            >
              <input
                type='radio'
                name='teacher'
                value={card.slug}
                checked={value === card.slug}
                onChange={() => onChange(card.slug)}
                aria-describedby={`teacher-focus-${card.slug}`}
                className='sr-only'
              />
              <TeacherEmblem teacher={card} size={47} />
              {/* A long one-word name (from the database) breaks inside
                  the card in place of spilling over its border. */}
              <span className='max-w-full [overflow-wrap:anywhere]'>
                {card.name}
              </span>
              {/* Hidden, so it stays out of the card's name; the radio still
                  reads it as its description. */}
              <span id={`teacher-focus-${card.slug}`} hidden>
                {card.focus}
              </span>
              {value === card.slug && (
                <span className='absolute top-1.5 right-1.5 grid size-[19px] place-items-center rounded-full bg-rose text-white ring-2 ring-white'>
                  <Icon name='check' size={15} />
                </span>
              )}
            </label>
            <button
              type='button'
              data-teacher-info
              aria-label={`What the ${card.name} teacher covers`}
              aria-expanded={info === card.slug}
              aria-controls={`teacher-info-${card.slug}`}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') {
                  pointing.current = true;
                  show(card.slug);
                }
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === 'mouse') {
                  pointing.current = false;
                  setLeaving(true);
                }
              }}
              onPointerDown={(event) => {
                pressedWith.current = event.pointerType;
              }}
              onClick={() => {
                const hovered =
                  pressedWith.current === 'mouse' && pointing.current;
                pressedWith.current = null;
                // The mouse already opened the box by pointing: its click
                // keeps the box. A finger, the keyboard or a screen reader
                // opens and closes.
                if (hovered || info !== card.slug) {
                  show(card.slug);
                } else {
                  setLeaving(false);
                  setInfo(null);
                }
              }}
              className='absolute right-0.5 bottom-0.5 grid size-8 cursor-pointer place-items-center rounded-full text-[#6c6b77] hover:bg-[#f0eff4] hover:text-night aria-expanded:bg-[#f0eff4] aria-expanded:text-night'
            >
              <Icon name='info' size={17} />
            </button>
            {/* Always here, and filled when open, so a screen reader says
                the text when it appears. */}
            <div
              id={`teacher-info-${card.slug}`}
              role='status'
              data-teacher-info
              // The mouse may move onto the box to read it.
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') {
                  setLeaving(false);
                }
              }}
              onPointerLeave={(event) => {
                if (event.pointerType === 'mouse') {
                  setLeaving(true);
                }
              }}
              className={`absolute top-full z-20 ${boxSide(index)}`}
            >
              {info === card.slug && (
                <p className='mt-1.5 w-56 max-w-[calc(100vw-2.5rem)] rounded-[11px] border border-[#dcdbe5] bg-white px-3.5 py-3 text-left text-sm leading-normal font-normal text-[#46454f] shadow-[0_8px_24px_#1b15211f]'>
                  <strong className='block font-semibold text-night'>
                    {card.name}
                  </strong>
                  {card.focus}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
      {action}
    </fieldset>
  );
}
