import React from 'react';
import { ShieldCheck, Lock, FileText, Trash2, Info } from 'lucide-react';
import { CURRENT_APP_VERSION } from '../../../config/appVersion';
import { triggerLegalDocModal, triggerPermissionsManagerModal } from '../../Legal/legalModalsBridge';
import { SettingSection, SettingRow } from '../SettingsPrimitives';

export const PrivacyTermsSection: React.FC = () => {
  return (
    <SettingSection title="PRIVACY, TERMS & PERMISSIONS" anchorId="settings-privacy" indexLabel="Privacy & Terms">
      <SettingRow
        icon={<ShieldCheck className="w-5 h-5" />}
        tone="emerald"
        title="App Permissions & Consent Manager"
        subtitle="Review or update Camera & Notification permissions"
        onClick={() => triggerPermissionsManagerModal()}
        showChevron
      />
      <SettingRow
        icon={<Lock className="w-5 h-5" />}
        tone="teal"
        title="Privacy Policy"
        subtitle="Data protection, RLS isolation & device usage disclosure"
        onClick={() => triggerLegalDocModal('privacy')}
        showChevron
      />
      <SettingRow
        icon={<FileText className="w-5 h-5" />}
        tone="amber"
        title="Terms & Conditions"
        subtitle="Play Store app license, GST & counter billing terms"
        onClick={() => triggerLegalDocModal('terms')}
        showChevron
      />
      <SettingRow
        icon={<Trash2 className="w-5 h-5" />}
        tone="rose"
        title="Account & Data Deletion Policy"
        subtitle="How to permanently delete store & worker data"
        onClick={() => triggerLegalDocModal('data-deletion')}
        showChevron
      />
      <SettingRow
        icon={<Info className="w-5 h-5" />}
        tone="teal"
        title="About Quiker ERP"
        subtitle={`v${CURRENT_APP_VERSION} • Android package com.yogeshwari.dairyinventory`}
        onClick={() => triggerLegalDocModal('about')}
        showChevron
      />
    </SettingSection>
  );
};
