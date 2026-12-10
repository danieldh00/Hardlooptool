<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

/** Polls the sign-in; on success stores the new settings (encrypted) and schedules the first sync after a minute. */
final class SetupPollController
{
    public function __invoke(GraphSetup $setup, CalendarSync $sync, string $id): JsonResponse
    {
        $outcome = $setup->poll($id);
        if ($outcome['status'] !== 'done') {
            return new JsonResponse(['status' => $outcome['status'], 'message' => $outcome['message'] ?? null]);
        }
        $sync->saveProvisioned($outcome['settings'] ?? []);
        // The new permission needs a moment at Microsoft; the first round runs after a minute.
        SyncCalendarJob::dispatch()->delay(now()->addMinute());

        return new JsonResponse(['status' => 'done', 'organization' => $outcome['organization'] ?? '', 'secretExpires' => $outcome['secretExpires'] ?? null, 'mailbox' => $outcome['mailbox'] ?? '']);
    }
}
