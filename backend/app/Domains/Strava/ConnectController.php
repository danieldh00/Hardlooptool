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
        $state = Str::random(32);
        $request->session()->put('strava_state', $state);

        return new RedirectResponse($client->authorizeUrl(rtrim(config('app.url') ?? '', '/').'/api/strava/callback', $state));
    }
}
