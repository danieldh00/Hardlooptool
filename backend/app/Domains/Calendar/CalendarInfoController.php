<?php

namespace App\Domains\Calendar;

use Illuminate\Http\JsonResponse;

/** The private subscription path of the feed, relative like every URL of the SPA. */
final class CalendarInfoController
{
    public function __invoke(): JsonResponse
    {
        return (new JsonResponse(['path' => 'api/calendar/'.IcsFeed::token().'.ics']))->header('Cache-Control', 'no-store');
    }
}
