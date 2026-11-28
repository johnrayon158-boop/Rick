import {
  APP_PERMISSION_LABELS,
  getRolePermissions,
} from "@/lib/auth/permissions";
import type { AppRole } from "@/types/auth";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Table, TableCell, TableHead } from "@/components/ui/table";

export function PermissionsCard({ role }: { role: AppRole }) {
  const permissions = getRolePermissions(role);

  return (
    <Card id="permissions" tone="sky">
      <CardHeader>
        <CardTitle>Your granted permissions</CardTitle>
        <CardDescription>
          Access is determined by your assigned JWL role and enforced by the
          server and database.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table aria-label="Permissions granted to your role">
          <thead>
            <tr>
              <TableHead>Capability</TableHead>
              <TableHead>Access</TableHead>
            </tr>
          </thead>
          <tbody>
            {permissions.map((permission) => (
              <tr key={permission}>
                <TableCell>{APP_PERMISSION_LABELS[permission]}</TableCell>
                <TableCell>
                  <StatusBadge status="granted">Granted</StatusBadge>
                </TableCell>
              </tr>
            ))}
          </tbody>
        </Table>
      </CardContent>
    </Card>
  );
}
