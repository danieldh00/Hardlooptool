<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

/** Laps and per-second data of one run for the analysis screen. */
final class ActivityDetailController
{
    public function __invoke(StravaSync $sync, string $id): JsonResponse
    {
        $detail = $sync->detail($id);
        if ($detail === null) {
            return new JsonResponse(['error' => 'not_found', 'message' => 'Loopje niet gevonden'], 404);
        }

        return (new JsonResponse($detail))->header('Cache-Control', 'no-store');
    }
}
