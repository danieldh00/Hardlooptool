<?php

namespace App\Domains\Sync;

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

        return $this->noStore($sync->sync($body));
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function noStore(array $data): JsonResponse
    {
        return (new JsonResponse($data))->header('Cache-Control', 'no-store');
    }
}
