<?php

namespace App\Domains\Strava;

use Illuminate\Http\JsonResponse;

final class StatusController
{
    public function __invoke(StravaStatus $status): JsonResponse
    {
        return (new JsonResponse($status->get()))->header('Cache-Control', 'no-store');
    }
}
