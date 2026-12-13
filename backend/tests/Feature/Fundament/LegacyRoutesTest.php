<?php

namespace Tests\Feature\Fundament;

use Illuminate\Routing\Route as LaravelRoute;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * Contract test: every API route of the old Node app (hardlopen/backend/src) must exist in the Laravel API,
 * or be listed below with a reason. This is the check that would have caught the missing /api/watch/<id>.workout.
 * It only checks that the route is registered (method + path shape); behaviour is covered by the domain tests.
 */
final class LegacyRoutesTest extends TestCase
{
    /** Old route => same route in the new API. Paths are written with `{}` for any parameter. */
    private const LEGACY = [
        'GET /api/sync', 'POST /api/sync',
        'POST /api/activities/import', 'GET /api/activities/{}/detail',
        'GET /api/agenda/status', 'GET /api/agenda/week', 'POST /api/agenda/config', 'POST /api/agenda/disconnect',
        'POST /api/agenda/setup', 'POST /api/agenda/setup/{}/poll', 'POST /api/agenda/setup/{}/cancel', 'POST /api/agenda/sync',
        'GET /api/calendar/info', 'GET /api/calendar/{}.ics',
        'POST /api/auth/login', 'POST /api/auth/logout',
        'GET /api/push/config', 'POST /api/push/prefs', 'POST /api/push/subscribe', 'POST /api/push/test', 'POST /api/push/unsubscribe',
        'GET /api/strava/callback', 'GET /api/strava/connect', 'GET /api/strava/status',
        'POST /api/strava/config', 'POST /api/strava/config/remove', 'POST /api/strava/disconnect', 'POST /api/strava/sync',
        'GET /api/strava/webhook/{}', 'POST /api/strava/webhook/{}', 'POST /api/strava/webhook/enable', 'POST /api/strava/webhook/disable',
        'GET /api/watch/{}.workout',
        'GET /api/admin/v1/meta', 'GET /api/admin/v1/openapi.json', 'GET /api/admin/v1/summary',
        'GET /api/admin/v1/{}', 'POST /api/admin/v1/{}', 'GET /api/admin/v1/{}/{}', 'PUT /api/admin/v1/{}/{}', 'DELETE /api/admin/v1/{}/{}',
        'GET /api/access/status', 'POST /api/access/password', 'POST /api/access/unlock', 'POST /api/access/lock',
        'GET /api/access/tokens', 'POST /api/access/tokens', 'GET /api/access/audit',
    ];

    /** Old route => where it lives now (the old path is gone on purpose). */
    private const MOVED = [
        'GET /api/auth/status' => 'GET /api/me',
        'GET /api/health' => 'GET /up',
    ];

    /** Old route => gone on purpose, with the reason. The Excel export is built in the browser (frontend/src/domain/export). */
    private const REMOVED = [
        'GET /api/export.xlsx' => 'Excel export runs in the browser from the local data',
    ];

    /**
     * Known gaps: routes the old app had and the new API does not have yet. The test fails when a route listed here
     * does exist (remove it from the list) so the list never hides a fixed gap, and when a gap is not listed.
     */
    private const KNOWN_MISSING = [];

    public function test_every_legacy_route_exists_or_is_a_known_gap(): void
    {
        $registered = $this->registered();
        $missing = [];
        $fixedButListed = [];

        foreach (self::LEGACY as $legacy) {
            $exists = in_array($legacy, $registered, true);
            $known = in_array($legacy, self::KNOWN_MISSING, true);
            if (! $exists && ! $known) {
                $missing[] = $legacy;
            }
            if ($exists && $known) {
                $fixedButListed[] = $legacy;
            }
        }

        foreach (self::MOVED as $new) {
            if (! in_array($new, $registered, true)) {
                $missing[] = $new;
            }
        }

        foreach (array_keys(self::REMOVED) as $removed) {
            $this->assertNotContains($removed, $registered, 'Removed on purpose, so it must not come back unnoticed: '.$removed);
        }

        $this->assertSame([], $missing, 'Routes of the old app missing in the Laravel API');
        $this->assertSame([], $fixedButListed, 'Remove from KNOWN_MISSING: the route exists now');
    }

    /** @return list<string> "METHOD /path" with every parameter as `{}` */
    private function registered(): array
    {
        $out = [];
        foreach (Route::getRoutes()->getRoutes() as $route) {
            /** @var LaravelRoute $route */
            $path = '/'.ltrim((string) preg_replace('/\{[^}]+\}/', '{}', $route->uri()), '/');
            foreach ($route->methods() as $method) {
                if ($method !== 'HEAD') {
                    $out[] = $method.' '.$path;
                }
            }
        }

        return array_values(array_unique($out));
    }
}
