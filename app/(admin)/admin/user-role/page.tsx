import { redirect } from 'next/navigation';

export default function UserRoleIndexPage() {
  redirect('/admin/user-role/roles');
}
