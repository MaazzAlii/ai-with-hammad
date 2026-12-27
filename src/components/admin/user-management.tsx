"use client";

import { Mail, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";

import { AdminForm } from "@/components/admin/admin-form";
import { CopyButton } from "@/components/admin/copy-button";
import { FormSection, SelectField, TextField } from "@/components/admin/fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/misc";
import { deleteUser, inviteUser, resendUserInvite } from "@/server/actions/users";

function SetupLinkAlert({ link, onDismiss }: { link: string; onDismiss?: () => void }) {
  return (
    <Alert tone="warning" className="mt-3">
      <p className="font-medium">One-time password setup link</p>
      <p className="mt-1 text-xs text-muted">Share this link directly with the user so they can set their password and sign in:</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <code className="max-w-full flex-1 truncate rounded bg-surface-2 px-2 py-1 font-mono text-xs">{link}</code>
        <CopyButton value={link} label="Copy setup link" />
        {onDismiss ? (
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        ) : null}
      </div>
    </Alert>
  );
}

export function UserAccountActions({
  userId,
  email,
  displayName,
  isActive,
}: {
  userId: string;
  email: string;
  displayName: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [resending, startResend] = useTransition();
  const [deleting, startDelete] = useTransition();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [setupLink, setSetupLink] = useState<string | null>(null);

  const handleResend = () => {
    startResend(async () => {
      const r = await resendUserInvite(userId);
      if (r.ok) {
        toast.success(r.message ?? "Sent");
        setSetupLink(r.data?.setupLink ?? null);
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  };

  const handleDelete = () => {
    startDelete(async () => {
      const r = await deleteUser(userId);
      setDeleteOpen(false);
      if (r.ok) {
        toast.success(r.message ?? "Deleted");
        router.refresh();
      } else {
        toast.error(r.error);
      }
    });
  };

  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!isActive || resending || deleting}
          onClick={handleResend}
          title={isActive ? "Send a fresh password setup or reset email" : "Activate this user first to send a setup email"}
        >
          <Mail />
          {resending ? "Sending…" : "Resend setup email"}
        </Button>

        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogTrigger asChild>
            <Button type="button" size="sm" variant="ghost" className="text-danger hover:bg-danger-soft hover:text-danger" disabled={resending || deleting}>
              <Trash2 />
              Delete user
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete {displayName || email}?</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <DialogDescription>
                This permanently removes {email} from staff access and revokes all sessions. This cannot be undone.
              </DialogDescription>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDeleteOpen(false)}>
                Cancel
              </Button>
              <Button type="button" variant="danger" disabled={deleting} onClick={handleDelete}>
                {deleting ? "Deleting…" : "Delete user"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {setupLink ? <SetupLinkAlert link={setupLink} onDismiss={() => setSetupLink(null)} /> : null}
    </div>
  );
}

export function UserInviteForm({ roleOptions }: { roleOptions: { value: string; label: string }[] }) {
  const [setupLink, setSetupLink] = useState<string | null>(null);
  const handleSuccess = useCallback((data?: { setupLink?: string }) => {
    setSetupLink(data?.setupLink ?? null);
  }, []);

  return (
    <div>
      <AdminForm action={inviteUser} submitLabel="Send invitation" compact onSuccess={handleSuccess}>
        <FormSection title="Invite a user" description="They receive an email link to set a password.">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField name="email" label="Email" type="email" required />
            <TextField name="fullName" label="Name" />
          </div>
          <SelectField name="role" label="Role" defaultValue="editor" options={roleOptions} />
        </FormSection>
      </AdminForm>
      {setupLink ? <SetupLinkAlert link={setupLink} onDismiss={() => setSetupLink(null)} /> : null}
    </div>
  );
}
