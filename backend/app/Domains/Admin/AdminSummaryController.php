<?php

namespace App\Domains\Admin;

use App\Domains\Admin\Summary\AdminSummary;
use App\Domains\Sync\SyncService;
use Illuminate\Http\JsonResponse;

/**
 * GET /api/admin/v1/summary: flat key figures for sensors in Home Assistant or a dashboard tile.
 */
final class AdminSummaryController
{
    public function __invoke(SyncService $sync): JsonResponse
    {
        $snapshot = $sync->snapshot();
        $timeZone = config('admin.timezone');

        return new JsonResponse(AdminSummary::build([
            'history' => $snapshot['history'],
            'activities' => $snapshot['activities'],
            'trainings' => $snapshot['trainings'],
            'profile' => $snapshot['profile'],
        ], is_string($timeZone) ? $timeZone : 'Europe/Amsterdam', (int) round(microtime(true) * 1000)));
    }
}
