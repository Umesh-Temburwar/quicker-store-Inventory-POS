import type { LegalDocKey } from './playStoreLegalContent';

export const OPEN_LEGAL_DOC_EVENT = 'quiker:open-legal-doc';
export const OPEN_PERMISSIONS_MODAL_EVENT = 'quiker:open-permissions-modal';

export const triggerLegalDocModal = (doc: LegalDocKey): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<LegalDocKey>(OPEN_LEGAL_DOC_EVENT, { detail: doc }));
};

export const triggerPermissionsManagerModal = (): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_PERMISSIONS_MODAL_EVENT));
};
