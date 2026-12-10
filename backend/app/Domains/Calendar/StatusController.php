<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

final class StatusController
{
    public function __invoke(CalendarSync $sync): JsonResponse
    {
        return (new JsonResponse($sync->status()))->header('Cache-Control', 'no-store');
    }
}
