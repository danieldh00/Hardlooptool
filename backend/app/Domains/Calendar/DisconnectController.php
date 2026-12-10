<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

final class DisconnectController
{
    public function __invoke(CalendarSync $sync): JsonResponse
    {
        $sync->disconnect();

        return new JsonResponse(['ok' => true]);
    }
}
