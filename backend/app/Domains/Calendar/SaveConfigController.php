<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

final class SaveConfigController
{
    public function __invoke(ConfigRequest $request, CalendarSync $sync): JsonResponse
    {
        $calendar = $sync->configure($request->validated());
        SyncCalendarJob::dispatch();

        return new JsonResponse(['ok' => true, 'calendar' => $calendar]);
    }
}
