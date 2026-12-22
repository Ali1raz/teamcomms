"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type SubscriptionDialogAction = "subscribe" | "unsubscribe";

export function SubscribeMessageDialog({
  action,
  isPending,
  onOpenChange,
  onConfirm,
}: {
  action: SubscriptionDialogAction | null;
  isPending: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const isSubscribe = action === "subscribe";

  return (
    <Dialog open={action !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isSubscribe ? "Subscribe to message" : "Unsubscribe from message"}
          </DialogTitle>
          <DialogDescription>
            {isSubscribe
              ? "You will receive an email when someone replies to this message. Subscribe to follow the conversation without keeping it open."
              : "You will stop receiving email notifications when someone replies to this message. You can subscribe again at any time."}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2">
          <DialogClose asChild>
            <Button variant="outline" disabled={isPending}>
              Cancel
            </Button>
          </DialogClose>

          <Button type="button" onClick={onConfirm} disabled={isPending}>
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {isSubscribe ? "Subscribing..." : "Unsubscribing..."}
              </>
            ) : isSubscribe ? (
              "Subscribe"
            ) : (
              "Unsubscribe"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
