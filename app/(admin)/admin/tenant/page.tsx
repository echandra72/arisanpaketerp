'use client';

import * as React from 'react';
import { Building2, MailPlus, Megaphone, Plus, Send, ShieldAlert } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchCollectors, fetchProfileInvitations, fetchTenants } from '@/lib/queries';
import { useSupabaseRealtime } from '@/lib/useRealtime';
import { useAdminTenant } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { tanggalJamWIB } from '@/lib/format';
import { TENANT_STATUS_LABELS, USER_ROLE_LABELS } from '@/lib/constants';
import type {
  Collector,
  ProfileInvitation,
  Tenant,
  TenantStatus,
  UserRole,
} from '@/lib/types';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorBanner,
  Input,
  Modal,
  Select,
  Spinner,
  Table,
  Tabs,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  useToast,
} from '@/components/ui';

/**
 * Manajemen Tenant & Undangan Profil (/admin/tenant) — KHUSUS super_admin
 * Sumber data & tulis: public.tenants, public.profile_invitations, public.collectors
 */
export default function AdminTenantPage() {
  const toast = useToast();
  const { openComposeMessage } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [myRole, setMyRole] = React.useState<UserRole | null>(null);
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [invitations, setInvitations] = React.useState<ProfileInvitation[]>([]);
  const [collectors, setCollectors] = React.useState<Collector[]>([]);
  const [tab, setTab] = React.useState('tenants');
  const [showGuide, setShowGuide] = React.useState(false);

  // Modal Tenant
  const [tenantModal, setTenantModal] = React.useState(false);
  const [editingTenant, setEditingTenant] = React.useState<Tenant | null>(null);
  const [tName, setTName] = React.useState('');
  const [tSlug, setTSlug] = React.useState('');
  const [tStatus, setTStatus] = React.useState<TenantStatus>('active');
  const [tContact, setTContact] = React.useState('');
  const [tPhone, setTPhone] = React.useState('');
  const [tAddress, setTAddress] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  // Modal Undangan
  const [invModal, setInvModal] = React.useState(false);
  const [invTenantId, setInvTenantId] = React.useState('');
  const [invEmail, setInvEmail] = React.useState('');
  const [invRole, setInvRole] = React.useState<'owner' | 'admin' | 'collector'>('owner');
  const [invCollectorId, setInvCollectorId] = React.useState('');
  const [invName, setInvName] = React.useState('');
  const [invPhone, setInvPhone] = React.useState('');

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('Sesi tidak ditemukan.');

      const { data: prof } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle();

      setMyRole(prof?.role ?? null);
      if (prof?.role !== 'super_admin') {
        if (!silent) setLoading(false);
        return;
      }

      const [tList, iList, cList] = await Promise.all([
        fetchTenants(supabase),
        fetchProfileInvitations(supabase),
        fetchCollectors(supabase),
      ]);
      setTenants(tList);
      setInvitations(iList);
      setCollectors(cList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat manajemen tenant.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(['tenants', 'profile_invitations', 'collectors'], () => {
    void load(true);
  });

  const tenantMap = React.useMemo(() => {
    const m = new Map<string, Tenant>();
    for (const t of tenants) m.set(t.id, t);
    return m;
  }, [tenants]);

  const openCreateTenant = () => {
    setEditingTenant(null);
    setTName('');
    setTSlug('');
    setTStatus('active');
    setTContact('');
    setTPhone('');
    setTAddress('');
    setTenantModal(true);
  };

  const openEditTenant = (t: Tenant) => {
    setEditingTenant(t);
    setTName(t.name);
    setTSlug(t.slug);
    setTStatus(t.status);
    setTContact(t.owner_contact_name ?? '');
    setTPhone(t.owner_contact_phone ?? '');
    setTAddress(t.address ?? '');
    setTenantModal(true);
  };

  const handleSaveTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const supabase = createClient();
      const cleanSlug = tSlug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-|-$/g, '');

      if (editingTenant) {
        const { error: updErr } = await supabase
          .from('tenants')
          .update({
            name: tName.trim(),
            slug: cleanSlug,
            status: tStatus,
            owner_contact_name: tContact.trim() || null,
            owner_contact_phone: tPhone.trim() || null,
            address: tAddress.trim() || null,
          })
          .eq('id', editingTenant.id);
        if (updErr) throw new Error(updErr.message);
        toast.success('Tenant diperbarui', tName.trim());
      } else {
        const { data: created, error: insErr } = await supabase
          .from('tenants')
          .insert({
            name: tName.trim(),
            slug: cleanSlug,
            status: tStatus,
            owner_contact_name: tContact.trim() || null,
            owner_contact_phone: tPhone.trim() || null,
            address: tAddress.trim() || null,
          })
          .select('id')
          .single();
        if (insErr) throw new Error(insErr.message);

        // Buat baris app_settings default untuk tenant baru agar siap buat kontrak
        if (created?.id) {
          await supabase.from('app_settings').insert({
            tenant_id: created.id,
            default_reward_rate: 0.07,
            grace_period_days: 3,
            late_fee_enabled: false,
          });
        }
        toast.success('Tenant baru dibuat', 'Pengaturan default (app_settings) otomatis disiapkan.');
      }
      setTenantModal(false);
      await load();
    } catch (err) {
      toast.error('Gagal menyimpan tenant', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (!invTenantId) throw new Error('Pilih tenant.');
      if (invRole === 'collector' && !invCollectorId) {
        throw new Error('Role collector wajib memilih data kolektor yang ditautkan.');
      }
      const supabase = createClient();
      const { error: insErr } = await supabase.from('profile_invitations').insert({
        tenant_id: invTenantId,
        email: invEmail.trim().toLowerCase(),
        role: invRole,
        collector_id: invRole === 'collector' ? invCollectorId : null,
        full_name: invName.trim(),
        phone: invPhone.trim() || null,
      });
      if (insErr) throw new Error(insErr.message);
      toast.success(
        'Undangan profil dibuat',
        `Saat akun ${invEmail.trim().toLowerCase()} dibuat/login di Supabase Auth, profil otomatis terhubung.`
      );
      setInvModal(false);
      setInvEmail('');
      setInvName('');
      setInvPhone('');
      setInvCollectorId('');
      await load();
    } catch (err) {
      toast.error('Gagal membuat undangan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spinner label="Memuat manajemen tenant..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  if (myRole !== 'super_admin') {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6 text-rose-500" />}
        title="Akses Khusus Super Admin"
        description="Halaman pengelolaan grup usaha (tenants) dan undangan lintas-tenant hanya dapat diakses oleh role super_admin."
      />
    );
  }

  const tenantCollectors = collectors.filter((c) => c.tenant_id === invTenantId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Manajemen Tenant &amp; Undangan</h1>
          <p className="text-sm text-slate-500">
            Kelola grup usaha multi-tenant dan pre-provisioning akun Owner / Admin / Kolektor.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button
            variant="outline"
            onClick={() =>
              openComposeMessage({
                targetScope: 'all_tenants',
                sourceModule: 'tenant',
              })
            }
          >
            <Megaphone className="h-4 w-4 text-blue-600" />
            Broadcast Semua Tenant
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setInvTenantId(tenants[0]?.id ?? '');
              setInvRole('owner');
              setInvCollectorId('');
              setInvModal(true);
            }}
          >
            <MailPlus className="h-4 w-4" />
            Undang Pengguna
          </Button>
          <Button onClick={openCreateTenant}>
            <Plus className="h-4 w-4" />
            Tambah Tenant
          </Button>
        </div>
      </div>

      {/* Petunjuk Pemakaian (Tertutup Secara Default) */}
      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Manajemen Tenant & Undangan"
        summary="Panduan khusus Super Admin untuk mengelola grup usaha multi-tenant, pre-provisioning akun Owner/Admin/Kolektor, dan broadcast pesan."
        steps={[
          <React.Fragment key="t1">
            <strong>Hak Akses Khusus Super Admin:</strong> Menu ini hanya terlihat dan dapat
            diakses oleh akun ber-role <code>super_admin</code>. Seluruh grup usaha (tenant) yang
            dibuat di sini otomatis terisolasi ketat satu sama lain oleh Row-Level Security (RLS)
            PostgreSQL — pengguna dari satu tenant tidak pernah bisa melihat data barang, konsumen,
            setoran, maupun pesan milik tenant lain.
          </React.Fragment>,
          <React.Fragment key="t2">
            <strong>Menambah Tenant / Grup Usaha Baru:</strong> Klik tombol biru{' '}
            <em>+ Tambah Tenant</em> di header → isi <strong>Nama Grup Usaha</strong>,{' '}
            <strong>Slug</strong> (kode unik huruf kecil tanpa spasi, mis. <code>paket-surya</code>),
            Nama &amp; HP Kontak Owner, Alamat, dan Status (<em>Aktif</em>). Saat tenant baru
            terdaftar, tenant tersebut langsung muncul secara realtime di dropdown{' '}
            <em>Filter Tenant</em> Top Bar Super Admin dan siap dibuatkan pengaturan, periode,
            master barang, serta undangan akun.
          </React.Fragment>,
          <React.Fragment key="t3">
            <strong>Mengubah &amp; Mengatur Status Tenant:</strong> Pada tab{' '}
            <em>Daftar Tenant / Grup Usaha</em>, klik tombol <em>Ubah</em> pada baris tenant untuk
            memperbarui profil atau mengubah statusnya: <strong>Aktif</strong> (operasional normal),{' '}
            <strong>Ditangguhkan (Suspended)</strong> (membekukan transaksi baru bila masa langganan
            bermasalah), atau <strong>Diarsipkan (Archived)</strong> (grup sudah tidak berjalan).
          </React.Fragment>,
          <React.Fragment key="t4">
            <strong>Mengundang Pengguna (Pre-Provisioning Owner / Admin / Kolektor):</strong> Klik{' '}
            <em>Undang Pengguna</em> di header → pilih <strong>Tenant</strong> tujuan → masukkan{' '}
            <strong>Email</strong> (wajib sama persis dengan email login di Supabase Auth) → pilih{' '}
            <strong>Role</strong> (<code>owner</code>, <code>admin</code>, atau{' '}
            <code>collector</code>) → isi Nama Lengkap &amp; No. HP. Khusus role{' '}
            <strong>Kolektor</strong>, wajib memilih <strong>Data Kolektor</strong> dari menu{' '}
            <em>Kolektor</em> terlebih dahulu agar akun login HP langsung terhubung ke konsumen
            binaan dan saldo reward kolektor tersebut.
          </React.Fragment>,
          <React.Fragment key="t5">
            <strong>Alur Aktivasi &amp; Status Klaim Undangan:</strong> Setelah undangan tersimpan
            pada tab <em>Undangan Profil</em> (status <em>Menunggu Klaim</em>), buatkan akun email
            tersebut di Supabase Authentication (atau minta user mendaftar/login). Trigger database{' '}
            <code>tg_sync_auth_user_profile</code> &amp; RPC otomatis menautkan akun ke{' '}
            <code>public.profiles</code> sesuai role &amp; tenant-nya dan mengubah status undangan
            menjadi <strong>Sudah Diklaim</strong>.
          </React.Fragment>,
          <React.Fragment key="t6">
            <strong>Broadcast Semua Tenant &amp; Kirim Pesan per Tenant:</strong> Klik{' '}
            <em>Broadcast Semua Tenant</em> di header untuk mengirim pengumuman platform secara
            realtime ke seluruh tenant (pilihan Admin &amp; Kolektor atau Khusus Admin), atau klik{' '}
            tombol <em>Kirim Pesan</em> pada baris tenant tertentu untuk mengirim pemberitahuan
            langsung ke tenant tersebut. Penerima langsung mendapatkan popup Toast dan badge angka di
            ikon Lonceng Notifikasi.
          </React.Fragment>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Sebelum mengundang akun <strong>Kolektor</strong> (untuk aplikasi Mobile PWA), pastikan
            profil kolektornya sudah dibuat terlebih dahulu pada menu <em>Kolektor</em> di bawah
            tenant yang sama agar muncul pada dropdown penautan kolektor. Untuk akun{' '}
            <strong>Owner / Admin Tenant</strong>, tampilan badge tenant dan dropdown pindah tenant
            otomatis disembunyikan demi menjaga privasi multi-tenant.
          </>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'tenants', label: 'Daftar Tenant / Grup Usaha', count: tenants.length },
          { value: 'invites', label: 'Undangan Profil (profile_invitations)', count: invitations.length },
        ]}
      />

      {tab === 'tenants' ? (
        <Card>
          <CardHeader title="Grup Usaha Terdaftar" subtitle="Sumber: public.tenants" />
          <CardBody className="p-0">
            <Table>
              <Thead>
                <Tr>
                  <Th>Nama Grup &amp; Slug</Th>
                  <Th>Kontak Owner</Th>
                  <Th>Alamat</Th>
                  <Th>Status</Th>
                  <Th align="right">Aksi</Th>
                </Tr>
              </Thead>
              <Tbody>
                {tenants.map((t) => (
                  <Tr key={t.id}>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-blue-600 shrink-0" />
                        <div>
                          <p className="font-semibold text-slate-900">{t.name}</p>
                          <p className="font-mono text-xs text-slate-500">{t.slug}</p>
                        </div>
                      </div>
                    </Td>
                    <Td className="text-xs">
                      <p className="font-medium text-slate-800">{t.owner_contact_name || '-'}</p>
                      <p className="text-slate-500">{t.owner_contact_phone || '-'}</p>
                    </Td>
                    <Td className="text-xs text-slate-600 max-w-xs truncate">{t.address || '-'}</Td>
                    <Td>
                      <Badge
                        tone={
                          t.status === 'active'
                            ? 'success'
                            : t.status === 'suspended'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {TENANT_STATUS_LABELS[t.status]}
                      </Badge>
                    </Td>
                    <Td align="right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            openComposeMessage({
                              targetScope: 'tenant_all',
                              targetTenantId: t.id,
                              subject: `Pengumuman untuk ${t.name}`,
                              sourceModule: 'tenant',
                            })
                          }
                        >
                          <Send className="h-3.5 w-3.5 text-blue-600" />
                          Kirim Pesan
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => openEditTenant(t)}>
                          Ubah
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader
            title="Daftar Undangan Profil"
            subtitle="Saat email di bawah dibuat di Supabase Auth, trigger otomatis mengisi public.profiles"
          />
          <CardBody className="p-0">
            <Table>
              <Thead>
                <Tr>
                  <Th>Email &amp; Nama</Th>
                  <Th>Tenant</Th>
                  <Th>Role</Th>
                  <Th>Status Klaim</Th>
                </Tr>
              </Thead>
              <Tbody>
                {invitations.map((inv) => (
                  <Tr key={inv.id}>
                    <Td>
                      <p className="font-semibold text-slate-900">{inv.full_name}</p>
                      <p className="font-mono text-xs text-slate-500">{inv.email}</p>
                    </Td>
                    <Td className="text-xs font-medium text-slate-800">
                      {tenantMap.get(inv.tenant_id)?.name ?? inv.tenant_id.slice(0, 8)}
                    </Td>
                    <Td>
                      <Badge tone={inv.role === 'collector' ? 'info' : 'purple'}>
                        {USER_ROLE_LABELS[inv.role]}
                      </Badge>
                    </Td>
                    <Td className="text-xs">
                      {inv.accepted_at ? (
                        <Badge tone="success">Aktif ({tanggalJamWIB(inv.accepted_at)})</Badge>
                      ) : (
                        <Badge tone="warning">Menunggu Akun Auth</Badge>
                      )}
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </CardBody>
        </Card>
      )}

      {/* Modal Tenant */}
      <Modal
        open={tenantModal}
        onClose={() => !saving && setTenantModal(false)}
        headerTone="primary"
        title={editingTenant ? `Ubah Tenant ${editingTenant.name}` : 'Tambah Tenant / Grup Usaha Baru'}
        footer={
          <>
            <Button variant="outline" onClick={() => setTenantModal(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" form="form-tenant" loading={saving}>
              Simpan Tenant
            </Button>
          </>
        }
      >
        <form id="form-tenant" onSubmit={handleSaveTenant} className="space-y-3.5">
          <Input
            label="Nama Grup Usaha"
            tone="tinted"
            required
            placeholder="Paket Berkah Jaya"
            value={tName}
            onChange={(e) => {
              setTName(e.target.value);
              if (!editingTenant) {
                setTSlug(
                  e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '')
                );
              }
            }}
          />
          <Input label="Slug (Huruf kecil & tanda hubung)" tone="tinted" required placeholder="paket-berkah-jaya" value={tSlug} onChange={(e) => setTSlug(e.target.value)} />
          <Select
            label="Status Tenant"
            tone="tinted"
            value={tStatus}
            onChange={(e) => setTStatus(e.target.value as TenantStatus)}
            options={(['active', 'suspended', 'archived'] as TenantStatus[]).map((s) => ({
              value: s,
              label: TENANT_STATUS_LABELS[s],
            }))}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Nama Kontak Owner" tone="tinted" value={tContact} onChange={(e) => setTContact(e.target.value)} />
            <Input label="No. HP Owner" tone="tinted" value={tPhone} onChange={(e) => setTPhone(e.target.value)} />
          </div>
          <Input label="Alamat Usaha" tone="tinted" value={tAddress} onChange={(e) => setTAddress(e.target.value)} />
        </form>
      </Modal>

      {/* Modal Undangan */}
      <Modal
        open={invModal}
        onClose={() => !saving && setInvModal(false)}
        headerTone="primary"
        title="Undang Owner / Admin / Kolektor"
        subtitle="Simpan ke profile_invitations lalu aktifkan lewat menu Manajemen User atau Link WA."
        footer={
          <>
            <Button variant="outline" onClick={() => setInvModal(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" form="form-invite" loading={saving}>
              Buat Undangan
            </Button>
          </>
        }
      >
        <form id="form-invite" onSubmit={handleCreateInvite} className="space-y-3.5">
          <Select
            label="Tenant"
            tone="tinted"
            required
            value={invTenantId}
            onChange={(e) => {
              setInvTenantId(e.target.value);
              setInvCollectorId('');
            }}
            options={tenants.map((t) => ({ value: t.id, label: t.name }))}
          />
          <Input label="Email Login" tone="tinted" type="email" required placeholder="user@usaha.com" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
          <Select
            label="Peran (Role)"
            tone="tinted"
            required
            value={invRole}
            onChange={(e) => setInvRole(e.target.value as 'owner' | 'admin' | 'collector')}
            options={[
              { value: 'owner', label: 'Owner (Pemilik Tenant)' },
              { value: 'admin', label: 'Admin (Staff Back-Office Tenant)' },
              { value: 'collector', label: 'Kolektor (Mobile PWA)' },
            ]}
          />
          {invRole === 'collector' && (
            <Select
              label="Tautkan ke Data Kolektor"
              tone="tinted"
              required
              placeholder="-- Pilih kolektor di tenant ini --"
              value={invCollectorId}
              onChange={(e) => {
                setInvCollectorId(e.target.value);
                const c = tenantCollectors.find((x) => x.id === e.target.value);
                if (c) {
                  setInvName(c.full_name);
                  setInvPhone(c.phone);
                }
              }}
              options={tenantCollectors.map((c) => ({
                value: c.id,
                label: `${c.full_name} (${c.collector_code} • ${c.phone})`,
              }))}
            />
          )}
          <Input label="Nama Lengkap" tone="tinted" required value={invName} onChange={(e) => setInvName(e.target.value)} />
          <Input label="No. HP (Opsional)" tone="tinted" value={invPhone} onChange={(e) => setInvPhone(e.target.value)} />
        </form>
      </Modal>
    </div>
  );
}
