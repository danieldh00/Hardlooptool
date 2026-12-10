<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

final class SyncController
{
    public function __invoke(CalendarSync $sync): JsonResponse
    {
        return new JsonResponse($sync->run());
    }
}
