import { useEffect, useLayoutEffect, useState } from "react";
import {
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { Agenda } from "@/agenda/Agenda";
import { LogPage } from "@/agenda/LogPage";
import { DensityContext, useDensityState } from "@/density";
import { LookContext, useLookState } from "@/look";
import { Help, HelpPage } from "@/help/Help";
import { ThemeContext, useThemeState } from "@/theme";
import { TypographyContext, useTypographyState } from "@/typography";
import { SettingsPage, isSettingsKey } from "@/settings/Settings";
import { PreviewPage } from "@/writing/Preview";
import { toggleWriting, writingAt } from "@/writing/mode";
import { flashEcho, onEmacsPageKey } from "@/editor/emacsMode";
import { WritingLayoutContext, useWritingLayoutState } from "@/writing/layout";
import { SearchPalette } from "@/search/SearchPalette";
import { closePanel, foldAllToggle, zoomOutToHeading } from "@/editor/editorActions";
import { isPopNotes } from "@/editor/keymap";
import { Outline } from "@/editor/Outline";
import { LeftoverNotice } from "@/store/LeftoverNotice";
import { WorkshopNotice } from "@/share/WorkshopNotice";
import { ICloudSignedOut } from "@/icloud";
import { currentBackend } from "@/store/backend";
import { SyncStatus } from "@/sync/SyncStatus";
import { Welcome } from "@/onboarding/Welcome";
import { EchoLine } from "@/editor/EchoLine";
import { useStore, useStoreContext } from "@/store/useStore";
import { NotesPanel } from "@/editor/NotesPanel";
import { SaveKeys } from "@/files/SaveKeys";

/** Opt+<letter>, by key code (Opt rewrites the key): the view it opens. */
const VIEW_KEYS: Record<string, string> = {
  KeyA: "/",
  KeyP: "/open",
  KeyL: "/outline",
};

/** The Views nav's search button asks the shell to open the palette with this event. */
export const OPEN_SEARCH_EVENT = "organon:search";

/** Opt+/ asks the outline to open its Jump bar with this event. */
export const OPEN_JUMP_EVENT = "organon:jump";

/** The routes that show the outline (the root or a zoom): fold all acts only there. */
export function isOutlineRoute(pathname: string): boolean {
  return pathname === "/outline" || (pathname.startsWith("/n/") && !pathname.endsWith("/preview"));
}

/** A form field or other editable that is not an outline row (rows run their own keys). */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  );
}

/** The views in nav order, for Cmd+Shift+[ and ]; a zoom counts as the outline. */
const VIEW_ORDER = ["/", "/open", "/log", "/outline"];

function viewAfter(pathname: string, step: 1 | -1): string {
  const here = VIEW_ORDER.includes(pathname) ? pathname : "/outline";
  const i = VIEW_ORDER.indexOf(here);
  return VIEW_ORDER[(i + step + VIEW_ORDER.length) % VIEW_ORDER.length];
}

function TagPage() {
  const { tag } = useParams();
  return <Agenda view="tag" tag={tag ?? ""} />;
}

function ZoomedOutline() {
  const { id } = useParams();
  return <Outline zoomId={id ?? null} />;
}

/** The app shell: storage notice, flush-on-hide, and the routes: the Agenda, Open and Log views and the outline. Needs a StoreContext and a router. */
export default function App() {
  const store = useStoreContext();
  const storageUnavailable = useStore(store, (s) => s.storageUnavailable);
  const notesPanel = useStore(store, (s) => s.notesPanel);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [searching, setSearching] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const densityState = useDensityState();
  const lookState = useLookState();
  const themeState = useThemeState();
  const typographyState = useTypographyState();
  const writingLayoutState = useWritingLayoutState();

  useEffect(() => {
    const open = () => setSearching(true);
    window.addEventListener(OPEN_SEARCH_EVENT, open);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, open);
  }, []);

  // Emacs keys with no row focused (issue #11): the views, search and the key reference from any page.
  // Capture phase, so a prefix's next key never reaches Organon's own handling first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onEmacsPageKey(e, navigate, isOutlineRoute(pathname));
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [navigate, pathname]);

  // Keys from anywhere, all Opt chords matched on e.code (Opt rewrites e.key: a is å). The apps bind
  // nothing on Cmd, so Ctrl and Cmd return at once. Opt+A agenda, Opt+P open tasks (Opt+O is taken system-wide on Mike's Mac), Opt+L the list
  // (outline), Opt+H the key panel (toggled; the /help page closes itself), Opt+Shift+H the next theme,
  // Opt+M the metadata density, Opt+Shift+M the look (Clean / Org), Opt+Shift+/ search, Opt+/ Jump on the outline, Opt+Shift+[ and ] the
  // previous and next view, Opt+Shift+. fold / unfold all on the outline with no row focused (a
  // focused row runs it itself), never over a palette or in a field. Each is prevented, so no symbol
  // is typed into a focused row. Dead keys (Opt+E, N, U, I, `) are never bound.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The notes panel, where no row took the key: Ctrl+Opt+J from outside a row's notes (the panel's
      // close button, nothing focused) closes an open panel and does nothing otherwise; Escape from
      // the close button closes it. A panel note handles both itself.
      if (isPopNotes(e)) {
        if (e.defaultPrevented || store.notesPanel === null) return;
        e.preventDefault();
        closePanel(store, { toNote: true });
        return;
      }
      const active = document.activeElement;
      if (e.key === "Escape" && !e.defaultPrevented && active instanceof HTMLElement && active.closest(".notes-panel")) {
        e.preventDefault();
        closePanel(store, { toNote: false });
        return;
      }
      // Escape with no field holding the keyboard, on the outline (issue #70): up one rung, as from a
      // row's title. The notes panel closes first; zoomed, the view goes up a level with the caret on
      // the heading it left. Not under the key panel, search, or the outline's dialogs: theirs first.
      if (e.key === "Escape" && !e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (!isOutlineRoute(pathname) || helpOpen || searching) return;
        if (store.picker !== null || store.teleport !== null || store.linkPicker !== null) return;
        if (active !== null && active !== document.body && active !== document.documentElement) return;
        if (store.notesPanel !== null) {
          e.preventDefault();
          closePanel(store, { toNote: false });
          return;
        }
        if (zoomOutToHeading(store, navigate)) e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey || !e.altKey) return;
      // Opt+, opens Settings; the page closes itself on it.
      if (isSettingsKey(e)) {
        if (pathname === "/settings") return;
        e.preventDefault();
        setHelpOpen(false);
        navigate("/settings");
        return;
      }
      // The Help page closes itself on bare Opt+H; every other chord runs there too.
      if (pathname === "/help" && !e.shiftKey && e.code === "KeyH") return;
      const dialogOpen = store.picker !== null || store.teleport !== null;
      if (e.shiftKey) {
        if (e.code === "BracketLeft" || e.code === "BracketRight") {
          e.preventDefault();
          navigate(viewAfter(pathname, e.code === "BracketLeft" ? -1 : 1));
        } else if (e.code === "Slash") {
          e.preventDefault();
          // Not over the outline's own dialogs (the task picker, the teleport palette).
          if (dialogOpen) return;
          setSearching((s) => !s);
        } else if (e.code === "KeyH") {
          e.preventDefault();
          themeState.cycle();
        } else if (e.code === "KeyM") {
          // The look (issue #89): Clean or Org.
          e.preventDefault();
          lookState.toggle();
        } else if (e.code === "KeyP") {
          // Preview as Document, from a zoomed heading; the preview page closes itself on it.
          e.preventDefault();
          if (!isOutlineRoute(pathname) || dialogOpen) return;
          // The zoomed heading, or at the root the focused row.
          const id = store.zoomId ?? store.focus?.id ?? null;
          if (id === null) return flashEcho("Preview: zoom into a heading, or put the caret in one");
          navigate(`/n/${id}/preview`);
        } else if (e.code === "Period") {
          if (e.defaultPrevented || !isOutlineRoute(pathname)) return;
          if (searching || dialogOpen || isTypingTarget(e.target)) return;
          e.preventDefault();
          foldAllToggle({ store });
        }
        return;
      }
      if (e.code === "Slash") {
        // Opens Jump, from a focused row too; never types the ÷.
        e.preventDefault();
        if (!isOutlineRoute(pathname) || searching || dialogOpen) return;
        window.dispatchEvent(new Event(OPEN_JUMP_EVENT));
      } else if (e.code === "KeyW") {
        // Writing mode for the zoomed heading (never at the root), with or without a focused row.
        e.preventDefault();
        if (!isOutlineRoute(pathname)) return;
        if (store.zoomId !== null) {
          toggleWriting(store.tree, store.zoomId);
          return;
        }
        // At the root there is no heading to write in: the focused row becomes one, zoomed into.
        const id = store.focus?.id ?? null;
        if (id === null) return flashEcho("Writing mode: zoom into a heading, or put the caret in one");
        if (!writingAt(store.tree, id)) toggleWriting(store.tree, id);
        navigate(`/n/${id}`);
      } else if (e.code === "KeyM") {
        e.preventDefault();
        densityState.toggle();
      } else if (e.code === "KeyH") {
        e.preventDefault();
        // Help and the notes panel share the dock: opening help closes the panel.
        if (!helpOpen) closePanel(store, { toNote: true });
        setHelpOpen(!helpOpen);
      } else if (VIEW_KEYS[e.code]) {
        e.preventDefault();
        navigate(VIEW_KEYS[e.code]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, navigate, pathname, searching, helpOpen, densityState.toggle, lookState.toggle, themeState.cycle]);

  // The other half of the shared dock: the panel opening (observed from the store) closes help.
  // A layout effect, so help and the panel never paint together for a frame.
  useLayoutEffect(() => {
    if (notesPanel !== null) setHelpOpen(false);
  }, [notesPanel]);

  // The panel belongs to the outline: leaving its routes closes it.
  useEffect(() => {
    if (!isOutlineRoute(pathname)) store.closeNotesPanel();
  }, [store, pathname]);

  useEffect(() => {
    const flush = () => void store.flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [store]);

  return (
    <ThemeContext.Provider value={themeState}>
      <TypographyContext.Provider value={typographyState}>
      <WritingLayoutContext.Provider value={writingLayoutState}>
      <DensityContext.Provider value={densityState}>
      <LookContext.Provider value={lookState}>
        <div className="app">
          {storageUnavailable && (
            <p role="status" className="notice">
              Storage unavailable; edits stay in memory for this session.
            </p>
          )}
          {currentBackend() === "icloud" && <ICloudSignedOut />}
          <LeftoverNotice />
          <WorkshopNotice />
          {/* Before the routes on purpose: layout effects run in tree order, and the outline's caret placement
              must find the panel's note already holding its text (it is fixed-position, so DOM order is moot). */}
          {notesPanel && <NotesPanel id={notesPanel} />}
          <Routes>
            <Route path="/" element={<Agenda view="agenda" />} />
            <Route path="/open" element={<Agenda view="open" />} />
            <Route path="/log" element={<LogPage />} />
            <Route path="/outline" element={<Outline zoomId={null} />} />
            <Route path="/n/:id" element={<ZoomedOutline />} />
            <Route path="/n/:id/preview" element={<PreviewPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/welcome" element={<Welcome />} />
            <Route path="/tag/:tag" element={<TagPage />} />
          </Routes>
          {searching && <SearchPalette onClose={() => setSearching(false)} />}
          {helpOpen && pathname !== "/help" && <Help panel onClose={() => setHelpOpen(false)} />}
          <SaveKeys />
          <EchoLine />
          <SyncStatus />
        </div>
      </LookContext.Provider>
      </DensityContext.Provider>
      </WritingLayoutContext.Provider>
      </TypographyContext.Provider>
    </ThemeContext.Provider>
  );
}
