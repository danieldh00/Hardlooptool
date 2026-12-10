<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class WeekController
{
    public function __invoke(Request $request, CalendarSync $sync): JsonResponse
    {
        $request->validate(['start' => ['required', 'date_format:Y-m-d']]);

        return (new JsonResponse($sync->week($request->string('start')->toString())))->header('Cache-Control', 'no-store');
    }
}
