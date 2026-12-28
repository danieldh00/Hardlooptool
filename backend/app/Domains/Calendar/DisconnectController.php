<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

final class DisconnectController
{
    public function __invoke(CalendarSync $sync): JsonResponse
    {
        return new JsonResponse(['ok' => true, 'left' => $sync->disconnect()]);
    }
}
