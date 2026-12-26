import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { UnsavedChangesModal } from '../components/UnsavedChangesModal';

export interface DirtySectionEntry {
  label: string;
  isDirty: boolean;
  modifiedCount: number;
  discard: () => void;
  save?: () => Promise<boolean>;
}

interface UnsavedChangesContextValue {
  registerSection: (key: string, entry: DirtySectionEntry | null) => void;
  hasUnsavedChanges: boolean;
  dirtyLabels: string[];
  guardNavigation: (proceed: () => void) => void;
}

const UnsavedChangesContext = createContext<UnsavedChangesContextValue>({
  registerSection: () => {},
  hasUnsavedChanges: false,
  dirtyLabels: [],
  guardNavigation: (proceed) => proceed(),
});

export const useUnsavedChangesContext = () => useContext(UnsavedChangesContext);

/** Convenience hook for editable settings forms to register dirty state + Save/Discard. */
export const useRegisterDirtySection = (key: string, entry: DirtySectionEntry) => {
  const { registerSection } = useUnsavedChangesContext();
  const entryRef = useRef(entry);
  entryRef.current = entry;

  useEffect(() => {
    if (!entry.isDirty) {
      registerSection(key, null);
      return;
    }
    registerSection(key, {
      label: entry.label,
      isDirty: true,
      modifiedCount: entry.modifiedCount,
      discard: () => entryRef.current.discard(),
      save: entryRef.current.save ? () => entryRef.current.save!() : undefined,
    });
  }, [key, entry.isDirty, entry.label, entry.modifiedCount, registerSection]);

  useEffect(() => {
    return () => {
      registerSection(key, null);
    };
  }, [key, registerSection]);
};

export const UnsavedChangesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [entries, setEntries] = useState<Record<string, DirtySectionEntry>>({});
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const registerSection = useCallback((key: string, entry: DirtySectionEntry | null) => {
    setEntries((prev) => {
      if (!entry || !entry.isDirty) {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      const existing = prev[key];
      if (
        existing &&
        existing.label === entry.label &&
        existing.modifiedCount === entry.modifiedCount
      ) {
        return { ...prev, [key]: entry };
      }
      return { ...prev, [key]: entry };
    });
  }, []);

  const dirtyList = useMemo(() => Object.values(entries), [entries]);
  const hasUnsavedChanges = dirtyList.length > 0;
  const dirtyLabels = useMemo(() => dirtyList.map((e) => e.label), [dirtyList]);
  const canSaveAll = dirtyList.length > 0 && dirtyList.every((e) => Boolean(e.save));

  // Native browser reload / tab close protection ONLY when dirty
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  const guardNavigation = useCallback(
    (proceed: () => void) => {
      if (!hasUnsavedChanges) {
        proceed();
        return;
      }
      setSaveError(null);
      setPendingAction(() => proceed);
    },
    [hasUnsavedChanges]
  );

  const handleStay = () => {
    setPendingAction(null);
    setSaveError(null);
  };

  const handleDiscardAndContinue = () => {
    dirtyList.forEach((entry) => entry.discard());
    setEntries({});
    const action = pendingAction;
    setPendingAction(null);
    setSaveError(null);
    action?.();
  };

  const handleSaveAndContinue = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      for (const entry of dirtyList) {
        if (!entry.save) {
          setSaveError(`Please save "${entry.label}" manually before leaving.`);
          return;
        }
        const ok = await entry.save();
        if (!ok) {
          setSaveError(`Could not save "${entry.label}". Fix errors and try again.`);
          return;
        }
      }
      setEntries({});
      const action = pendingAction;
      setPendingAction(null);
      action?.();
    } finally {
      setIsSaving(false);
    }
  };

  const ctxValue = useMemo<UnsavedChangesContextValue>(
    () => ({ registerSection, hasUnsavedChanges, dirtyLabels, guardNavigation }),
    [registerSection, hasUnsavedChanges, dirtyLabels, guardNavigation]
  );

  return (
    <UnsavedChangesContext.Provider value={ctxValue}>
      {children}
      <UnsavedChangesModal
        isOpen={pendingAction !== null}
        dirtyLabels={dirtyLabels}
        canSave={canSaveAll}
        isSaving={isSaving}
        error={saveError}
        onStay={handleStay}
        onDiscardAndContinue={handleDiscardAndContinue}
        onSaveAndContinue={canSaveAll ? () => void handleSaveAndContinue() : undefined}
      />
    </UnsavedChangesContext.Provider>
  );
};
