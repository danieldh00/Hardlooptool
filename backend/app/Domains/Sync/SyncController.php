<?php

namespace App\Domains\Sync;

use App\Domains\Calendar\SyncCalendarJob;
use Illuminate\Http\JsonResponse;

/**
 * GET and POST /api/sync: the endpoints the offline-first clients (PWA) sync against.
 */
final class SyncController
{
    public function snapshot(SyncService $sync): JsonResponse
    {
        return $this->noStore($sync->snapshot());
    }

    public function push(SyncRequest $request, SyncService $sync): JsonResponse
    {
        /** @var array{trainings?: list<array<string, mixed>>|null, history?: list<array<string, mixed>>|null, profile?: list<array<string, mixed>>|null} $body */
        $body = $request->only(['trainings', 'history', 'profile']);

        $result = $sync->sync($body);
        // Planning changed: bring the shared calendar equal after a short pause (debounced by the job's uniqueness).
        if (($body['trainings'] ?? []) !== [] || ($body['history'] ?? []) !== []) {
            SyncCalendarJob::dispatch()->delay(now()->addSeconds(5));
        }

        return $this->noStore($result);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function noStore(array $data): JsonResponse
    {
        return (new JsonResponse($data))->header('Cache-Control', 'no-store');
    }
}
