<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

/** "Nu ophalen": runs the sync right away so the screen can show the result. */
final class SyncController
{
    public function __invoke(StravaSync $sync): JsonResponse
    {
        return (new JsonResponse($sync->sync()))->header('Cache-Control', 'no-store');
    }
}
