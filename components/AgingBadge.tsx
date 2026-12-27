import { Badge, type BadgeTone } from '@/components/ui';
import {
  FULFILLMENT_STATUS_LABELS,
  INSTALLMENT_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  PAYOUT_STATUS_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
} from '@/lib/constants';
import type {
  FulfillmentStatus,
  InstallmentStatus,
  PaymentStatus,
  PayoutStatus,
  SubscriptionStatus,
} from '@/lib/types';

export function AgingBadge({ bucket }: { bucket: string | null | undefined }) {
  const label = bucket || 'Lancar';
  let tone: BadgeTone = 'neutral';
  if (label === 'Lunas' || label === 'Lancar' || label === 'Belum Jatuh Tempo') {
    tone = 'success';
  } else if (label === '1-30 Hari') {
    tone = 'warning';
  } else if (label === '31-60 Hari') {
    tone = 'purple';
  } else if (label.includes('>60') || label.includes('Macet')) {
    tone = 'danger';
  } else if (label === 'Dibatalkan') {
    tone = 'neutral';
  }
  return <Badge tone={tone}>{label}</Badge>;
}

export function SubscriptionStatusBadge({ status }: { status: SubscriptionStatus | null | undefined }) {
  if (!status) return <Badge>-</Badge>;
  const tone: BadgeTone =
    status === 'active'
      ? 'info'
      : status === 'completed'
        ? 'success'
        : status === 'defaulted'
          ? 'danger'
          : 'neutral';
  return <Badge tone={tone}>{SUBSCRIPTION_STATUS_LABELS[status]}</Badge>;
}

export function FulfillmentStatusBadge({ status }: { status: FulfillmentStatus | null | undefined }) {
  if (!status) return <Badge>-</Badge>;
  const tone: BadgeTone =
    status === 'delivered' ? 'success' : status === 'procured' ? 'info' : 'warning';
  return <Badge tone={tone}>{FULFILLMENT_STATUS_LABELS[status]}</Badge>;
}

export function InstallmentStatusBadge({ status }: { status: InstallmentStatus | null | undefined }) {
  if (!status) return <Badge>-</Badge>;
  const tone: BadgeTone = status === 'paid' ? 'success' : status === 'partial' ? 'warning' : 'neutral';
  return <Badge tone={tone}>{INSTALLMENT_STATUS_LABELS[status]}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus | null | undefined }) {
  if (!status) return <Badge>-</Badge>;
  const tone: BadgeTone =
    status === 'verified'
      ? 'success'
      : status === 'pending'
        ? 'warning'
        : status === 'rejected'
          ? 'danger'
          : 'purple';
  return <Badge tone={tone}>{PAYMENT_STATUS_LABELS[status]}</Badge>;
}

export function PayoutStatusBadge({ status }: { status: PayoutStatus | null | undefined }) {
  if (!status) return <Badge>-</Badge>;
  const tone: BadgeTone =
    status === 'paid'
      ? 'success'
      : status === 'approved'
        ? 'info'
        : status === 'requested'
          ? 'warning'
          : 'danger';
  return <Badge tone={tone}>{PAYOUT_STATUS_LABELS[status]}</Badge>;
}
