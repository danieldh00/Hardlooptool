<?php

namespace App\Domains\Strava;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/** Start of the connection: the browser goes to Strava. The state lives in the session, against CSRF on the callback. */
final class ConnectController
{
    public function __invoke(Request $request, StravaClient $client): RedirectResponse
    {
        $base = config('app.url');
        $state = Str::random(32);
        $request->session()->put('strava_state', $state);

        return new RedirectResponse($client->authorizeUrl(rtrim(is_string($base) ? $base : '', '/').'/api/strava/callback', $state));
    }
}
