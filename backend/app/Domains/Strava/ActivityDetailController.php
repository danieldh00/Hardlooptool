<?php

namespace App\Domains\Strava;

use App\Domains\Garmin\GarminDetails;
use Illuminate\Http\JsonResponse;

/** Laps and per-second data of one training for the analysis screen. */
final class ActivityDetailController
{
    public function __invoke(StravaSync $strava, GarminDetails $garmin, string $id): JsonResponse
    {
        $detail = str_starts_with($id, 'garmin-') ? $garmin->detail($id) : $strava->detail($id);
        if ($detail === null) {
            return new JsonResponse(['error' => 'not_found', 'message' => 'Loopje niet gevonden'], 404);
        }

        return (new JsonResponse($detail))->header('Cache-Control', 'no-store');
    }
}
