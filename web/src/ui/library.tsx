import { useMemo, useState } from 'preact/hooks';
import type { Half } from '../domain/rows';
import { isErg } from '../domain/graph';
import { keptTogether } from '../domain/text';
import { LapListModel } from '../models/lap-list';
import { assign, groupsOf, lastOf, library, search, ungrouped, type Resume, type Section, type Tile } from '../models/library';
import { LogSheetModel } from '../models/log-sheet';
import type { Store } from '../store/store';
import { signIn } from './account';
import { createSheet, EditGroupsSheet } from './create';
import { Picker, Segmented } from './form';
import { sharedOverflow } from './gyms';
import { Icon } from './icons';
import { LapListSheet, LogSheet } from './log';
import { openMenu, present } from './overlay';
import { GoalDonut } from './parts';
import { goHome, openExercise } from './route';
import { theSync, useSignedOut, useStore } from './session';
import { useDragToGroup } from './drag';
import { EmptyLibrary, enter, usePasskey } from './welcome';

const halves = [{ value: 'strength' as Half, label: 'Strength' }, { value: 'endurance' as Half, label: 'Endurance' }];

/** Alone, or behind an exercise; or, on a wide screen, with one `beside` it. */
export function LibraryScreen({ isBehind, beside }: { isBehind?: boolean; beside?: string | null }) {
  const store = useStore(), { half } = store;
  const [query, setQuery] = useState('');
  const [isArranging, arrange] = useState(false);
  const { tiles, sections, resume } = useMemo(() => library(store, half), [store.revision, half]);
  const isSearching = query.trim() !== '';
  const open = (id: string) => { openExercise(id); setQuery(''); };
  const show = (half: Half) => {
    arrange(false);
    setQuery('');
    if (beside) goHome();
    store.half = half;
  };
  const noun = half === 'endurance' ? 'erg' : 'exercise';
  return (
    <div class="screen library" role={beside ? 'navigation' : 'main'} aria-label={beside ? 'Library' : undefined} inert={isBehind}>
      <div class="bar">
        <Segmented class="half-switch glass" label="Half" options={halves} value={half} onPick={show} />
        <div class="glass group">
          <button type="button" aria-label={`New ${noun}`} onClick={() => createSheet(half)}><Icon name="plus" /></button>
          {isArranging ? <button type="button" class="done" onClick={() => arrange(false)}>Done</button> : (
            <button
              type="button" aria-label="More" aria-haspopup="menu"
              onClick={event => openMenu(event, 'More', [
                { items: [
                  { label: 'Arrange', icon: 'grid', onPick: () => arrange(true) },
                  { label: 'Edit groups…', icon: 'folder', onPick: () => present(<EditGroupsSheet />) },
                ] },
                ...sharedOverflow(store),
              ])}
            ><Icon name="more" /></button>
          )}
        </div>
      </div>
      <div class="library-scroll">
        <h1 class="spoken">{half === 'strength' ? 'Strength' : 'Endurance'}</h1>
        <SignedOut />
        {isSearching ? <Results matches={search(tiles, query)} query={query.trim()} half={half} onOpen={open} />
          : sections.length ? (
            <Grid store={store} half={half} sections={sections} resume={isArranging ? null : resume} isArranging={isArranging} beside={beside} onOpen={open} />
          ) : <EmptyLibrary half={half} onCreate={() => createSheet(half)} />}
      </div>
      <div class="search-bar">
        <label class="search">
          <Icon name="search" />
          <input
            type="text" inputmode="search" enterkeyhint="search" autocapitalize="words" autocomplete="off" autocorrect="off" spellcheck={false}
            aria-label={`Search or add an ${noun}`} placeholder={`Search or add an ${noun}`} value={query}
            onInput={event => { setQuery(event.currentTarget.value); if (event.currentTarget.value) arrange(false); }}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setQuery(''); }}
          />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><Icon name="clear" /></button>}
        </label>
      </div>
    </div>
  );
}

function Grid({ store, half, sections, resume, isArranging, beside, onOpen }: {
  store: Store; half: Half; sections: Section[]; resume: Resume | null; isArranging: boolean; beside?: string | null; onOpen: (id: string) => void;
}) {
  const groups = groupsOf(store, half);
  const { target, handlers } = useDragToGroup((id, groupID) => assign(store, id, store.graph.groups.get(groupID ?? '') ?? null));
  return (
    <div class="sections">
      {resume && <ResumeCard resume={resume} store={store} onOpen={onOpen} />}
      {sections.map(section => (
        <section
          key={section.id} data-group={section.id ?? 'none'} aria-label={section.spokenHeader}
          class={`tiles ${section.id === null ? 'ungrouped' : ''} ${target === (section.id ?? 'none') ? 'targeted' : ''}`}
        >
          <h2><span>{section.title}</span><span class="count">{section.tiles.length}</span></h2>
          <div class="tile-grid">
            {section.tiles.map(tile => (
              <TileView
                key={tile.exercise.id} tile={tile} isOpen={tile.exercise.id === beside} drag={handlers(tile.exercise.id)} onOpen={() => onOpen(tile.exercise.id)}
                picker={isArranging && (
                  <Picker
                    label={`Group for ${tile.exercise.name}`} value={tile.exercise.group?.id ?? null}
                    onPick={id => assign(store, tile.exercise.id, store.graph.groups.get(id ?? '') ?? null)}
                    options={[{ value: null as string | null, label: ungrouped }, ...groups.map(g => ({ value: g.id as string | null, label: g.name }))]}
                  ><Icon name="moreFilled" /></Picker>
                )}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
function TileView({ tile: { exercise, subtitle }, isOpen, picker, drag, onOpen }: {
  tile: Tile; isOpen: boolean; picker: preact.JSX.Element | false; drag: object; onOpen: () => void;
}) {
  const content = (
    <>
      <span class="tile-name"><span>{exercise.name}</span>{picker}</span>
      {subtitle && (
        <span class="tile-subtitle" role={picker ? undefined : 'presentation'}>
          <Last {...subtitle} />
        </span>
      )}
    </>
  );
  return picker
    ? <div class="tile" {...drag}>{content}</div>
    : (
      <button
        type="button" class="tile" aria-current={isOpen || undefined} aria-label={`${exercise.name}, ${subtitle?.spoken ?? 'Nothing logged yet'}`}
        {...drag} onClick={onOpen}
      >{content}</button>
    );
}
/** What was done and when. A dot parts them on one line, and is gone where the day takes a line of its own. */
function Last({ done, day }: { done: string; day: string }) {
  return <><span>{keptTogether(done)}</span><span class="tile-day">{day}</span></>;
}

function ResumeCard({ resume: { exercise, done, day, spoken, ring }, store, onOpen }: {
  resume: Resume; store: Store; onOpen: (id: string) => void;
}) {
  const logAgain = () => {
    const machine = lastOf(exercise)?.machine ?? null;
    present(isErg(exercise)
      ? <LapListSheet model={new LapListModel(store, exercise, machine)} />
      : <LogSheet model={new LogSheetModel(store, exercise, machine)} />);
  };
  return (
    <div class="resume">
      <button type="button" class="resume-open" aria-label={`${exercise.name}, ${spoken}. Opens this exercise`} onClick={() => onOpen(exercise.id)}>
        <span class="resume-name">{exercise.name}</span>
        <span class="resume-last">
          {ring && <GoalDonut {...ring} />}<span class="tile-subtitle"><Last done={done} day={day} /></span>
        </span>
      </button>
      <button type="button" class="prominent" onClick={logAgain}>Log again</button>
    </div>
  );
}

function Results({ matches, query, half, onOpen }: { matches: Tile[]; query: string; half: Half; onOpen: (id: string) => void }) {
  return (
    <div class="results form-rows">
      {matches.map(({ exercise, subtitle }) => (
        <button
          type="button" key={exercise.id} class="row" aria-label={subtitle ? `${exercise.name}, ${subtitle.spoken}` : exercise.name}
          onClick={() => onOpen(exercise.id)}
        >{exercise.name}</button>
      ))}
      {!matches.length && (
        <button type="button" class="row action" onClick={() => createSheet(half, query)}><Icon name="add" />Create “{query}”</button>
      )}
    </div>
  );
}

/** Everything keeps working signed out, on this device alone, so this only says so. */
function SignedOut() {
  const isSignedOut = useSignedOut();
  const { isBusy, problem, use } = usePasskey(account => enter(account, theSync()));
  if (!isSignedOut) return null;
  return (
    <button type="button" class="signed-out" disabled={isBusy} onClick={() => use(signIn)}>
      <Icon name="person" /><span>{problem ?? 'Signed out'}</span><b>Sign in</b>
    </button>
  );
}
