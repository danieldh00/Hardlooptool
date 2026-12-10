<?php

namespace App\Domains\Strava;

use App\Domains\Integrations\IntegrationLog;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

/** Where Strava sends the browser back to; always ends in the settings screen with the outcome in the URL. */
final class CallbackController
{
    public function __invoke(Request $request, StravaClient $client, IntegrationLog $log): RedirectResponse
    {
        $expected = $request->session()->pull('strava_state');
        $given = $request->query('state');
        if (! is_string($expected) || ! is_string($given) || ! hash_equals($expected, $given)) {
            return $this->back('fout');
        }
        $code = $request->query('code');
        if ($request->query('error') !== null || ! is_string($code) || $code === '') {
            return $this->back('geweigerd');
        }
        if (! str_contains((string) $request->query('scope', ''), 'activity:read')) {
            return $this->back('rechten');
        }
        try {
            $client->exchangeCode($code);
        } catch (StravaException $e) {
            $log->write('strava', 'error', 'Koppelen mislukt: '.$e->getMessage());

            return $this->back('fout');
        }
        $log->write('strava', 'info', 'Strava gekoppeld.');
        SyncStravaJob::dispatch();

        return $this->back('gekoppeld');
    }

    private function back(string $outcome): RedirectResponse
    {
        return new RedirectResponse('/#/settings?strava='.$outcome);
    }
}
