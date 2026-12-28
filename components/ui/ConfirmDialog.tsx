'use client';

import * as React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary' | 'success';
  loading?: boolean;
  children?: React.ReactNode;
  confirmDisabled?: boolean;
  headerTone?: 'default' | 'primary' | 'danger';
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Batal',
  variant = 'primary',
  loading = false,
  children,
  confirmDisabled = false,
  headerTone,
}: ConfirmDialogProps) {
  const resolvedHeaderTone = headerTone ?? (variant === 'danger' ? 'danger' : 'primary');
  return (
    <Modal
      open={open}
      onClose={loading ? () => {} : onClose}
      title={title}
      headerTone={resolvedHeaderTone}
      maxWidth="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={variant}
            onClick={onConfirm}
            loading={loading}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          {variant === 'danger' && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
          )}
          <div className="text-sm text-slate-700 leading-relaxed">{description}</div>
        </div>
        {children}
      </div>
    </Modal>
  );
}
