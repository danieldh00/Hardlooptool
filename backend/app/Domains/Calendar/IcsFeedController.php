<?php

namespace App\Domains\Calendar;

use App\Domains\Sync\SyncService;
use Illuminate\Http\Response;

/** The feed itself: no login (calendar apps cannot), only on the secret token in the URL. */
final class IcsFeedController
{
    public function __invoke(SyncService $sync, string $token): Response
    {
        if (! hash_equals(IcsFeed::token(), $token)) {
            return new Response('', 404);
        }
        $snapshot = $sync->snapshot();
        $trainings = is_array($snapshot['trainings'] ?? null) ? array_values(array_filter($snapshot['trainings'], 'is_array')) : [];
        $history = is_array($snapshot['history'] ?? null) ? array_values(array_filter($snapshot['history'], 'is_array')) : [];

        return new Response(IcsFeed::build($trainings, $history), 200, ['Content-Type' => 'text/calendar; charset=utf-8', 'Cache-Control' => 'no-store']);
    }
}
