import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_SUBJECT =
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";

const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

webpush.setVapidDetails(
  VAPID_SUBJECT,
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY
);

interface Reminder {
  id: string;
  owner_id: string;
  recipient_id: string | null;
  reminder_type: string | null;
  title: string;
  description: string | null;
  due_at: string;
  completed: boolean;
}

interface PushSubscription {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  reminderId: string;
}

function jsonResponse(
  data: unknown,
  status = 200
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}

function isAuthorized(request: Request): boolean {
  const expected = Deno.env.get("CRON_SECRET");

  if (!expected) {
    return false;
  }

  return request.headers.get("x-cron-secret") === expected;
}

function getTargetUserIds(reminder: Reminder): string[] {
  const ids = [reminder.owner_id];

  if (
    reminder.reminder_type === "shared" &&
    reminder.recipient_id &&
    reminder.recipient_id !== reminder.owner_id
  ) {
    ids.push(reminder.recipient_id);
  }

  return [...new Set(ids.filter(Boolean))];
}

async function sendPush(
  subscription: PushSubscription,
  payload: PushPayload
): Promise<"sent" | "expired" | "failed"> {
  const pushSubscription = {
    endpoint: subscription.endpoint,
    keys: {
      p256dh: subscription.p256dh,
      auth: subscription.auth
    }
  };

  try {
    await webpush.sendNotification(
      pushSubscription,
      JSON.stringify(payload),
      {
        TTL: 60 * 60,
        urgency: "high"
      }
    );

    return "sent";
  } catch (error) {
    const statusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error
        ? Number(error.statusCode)
        : 0;

    if (statusCode === 404 || statusCode === 410) {
      return "expired";
    }

    console.error("Push-Versand fehlgeschlagen:", error);
    return "failed";
  }
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return jsonResponse(
      { error: "Method not allowed" },
      405
    );
  }

  if (!isAuthorized(request)) {
    return jsonResponse(
      { error: "Unauthorized" },
      401
    );
  }

  try {
    const now = new Date();
    const windowStart = new Date(
      now.getTime() - 15 * 60 * 1000
    ).toISOString();

    const { data: reminders, error: reminderError } =
      await supabase
        .from("remindr_reminders")
        .select(`
          id,
          owner_id,
          recipient_id,
          reminder_type,
          title,
          description,
          due_at,
          completed
        `)
        .eq("completed", false)
        .not("due_at", "is", null)
        .gte("due_at", windowStart)
        .lte("due_at", now.toISOString());

    if (reminderError) {
      throw reminderError;
    }

    const dueReminders = (reminders ?? []) as Reminder[];

    if (dueReminders.length === 0) {
      return jsonResponse({
        success: true,
        message: "Keine fälligen Erinnerungen.",
        sent: 0,
        failed: 0,
        expired: 0
      });
    }

    const reminderIds = dueReminders.map(
      reminder => reminder.id
    );

    const { data: sentLogs, error: logError } =
      await supabase
        .from("remindr_notification_log")
        .select("reminder_id, user_id")
        .in("reminder_id", reminderIds);

    if (logError) {
      throw logError;
    }

    const sentSet = new Set(
      (sentLogs ?? []).map(
        item => `${item.reminder_id}:${item.user_id}`
      )
    );

    const userIds = [
      ...new Set(
        dueReminders.flatMap(reminder => getTargetUserIds(reminder))
      )
    ];

    const { data: subscriptions, error: subscriptionError } =
      await supabase
        .from("remindr_push_subscriptions")
        .select(`
          id,
          user_id,
          endpoint,
          p256dh,
          auth
        `)
        .in("user_id", userIds);

    if (subscriptionError) {
      throw subscriptionError;
    }

    const subscriptionList =
      (subscriptions ?? []) as PushSubscription[];

    let sent = 0;
    let failed = 0;
    let expired = 0;

    for (const reminder of dueReminders) {
      const targetUserIds = getTargetUserIds(reminder);

      for (const userId of targetUserIds) {
        const logKey = `${reminder.id}:${userId}`;

        if (sentSet.has(logKey)) {
          continue;
        }

        const userSubscriptions = subscriptionList.filter(
          subscription => subscription.user_id === userId
        );

        if (userSubscriptions.length === 0) {
          continue;
        }

        const payload: PushPayload = {
          title: "REMINDR",
          body: reminder.title,
          url: "/?view=dashboard",
          tag: `reminder-${reminder.id}`,
          reminderId: reminder.id
        };

        let userReceived = false;

        for (const subscription of userSubscriptions) {
          const result = await sendPush(
            subscription,
            payload
          );

          if (result === "sent") {
            sent++;
            userReceived = true;
          } else if (result === "expired") {
            expired++;

            await supabase
              .from("remindr_push_subscriptions")
              .delete()
              .eq("id", subscription.id);
          } else {
            failed++;
          }
        }

        if (userReceived) {
          const { error: insertLogError } =
            await supabase
              .from("remindr_notification_log")
              .insert({
                reminder_id: reminder.id,
                user_id: userId,
                sent_at: new Date().toISOString()
              });

          if (insertLogError) {
            console.error(
              "Benachrichtigungsprotokoll fehlgeschlagen:",
              insertLogError
            );
          }
        }
      }
    }

    return jsonResponse({
      success: true,
      remindersChecked: dueReminders.length,
      sent,
      failed,
      expired
    });

  } catch (error) {
    console.error("REMINDR Push Backend:", error);

    return jsonResponse({
      success: false,
      error: "Interner Fehler beim Push-Versand."
    }, 500);
  }
});
