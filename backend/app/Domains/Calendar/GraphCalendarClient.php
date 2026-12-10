<?php

namespace App\Domains\Calendar;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Microsoft Graph calendar calls, app-only (client credentials, scope Calendars.ReadWrite on one mailbox).
 * The access token lives in the cache for its lifetime minus two minutes, keyed on the app registration.
 */
final class GraphCalendarClient
{
    private const LOGIN = 'https://login.microsoftonline.com';

    private const API = 'https://graph.microsoft.com/v1.0';

    /**
     * @param  array<mixed, mixed>|null  $body
     * @param  array<string, string>  $headers
     * @return array{status: int, data: array<mixed, mixed>|null}
     */
    public function call(CalendarSettings $config, string $method, string $path, ?array $body = null, array $headers = []): array
    {
        $request = Http::timeout(15)->withToken($this->token($config))->withHeaders($headers);
        try {
            $response = match ($method) {
                'GET' => $request->get(self::API.$path),
                'DELETE' => $request->delete(self::API.$path),
                'PATCH' => $request->asJson()->patch(self::API.$path, $body ?? []),
                'POST' => $request->asJson()->post(self::API.$path, $body ?? []),
                default => throw new \InvalidArgumentException('Unsupported method'),
            };
        } catch (ConnectionException) {
            throw new CalendarException('Microsoft Graph is niet bereikbaar', 424, 'graph_error');
        }
        assert($response instanceof Response);
        $json = $response->json();

        return ['status' => $response->status(), 'data' => is_array($json) ? $json : null];
    }

    public function mailboxPath(CalendarSettings $config): string
    {
        return '/users/'.rawurlencode($config->mailbox);
    }

    public function calendarPath(CalendarSettings $config): string
    {
        $calendarId = $config->calendarId;

        return $calendarId !== '' ? $this->mailboxPath($config).'/calendars/'.rawurlencode($calendarId) : $this->mailboxPath($config).'/calendar';
    }

    public function failure(int $status): CalendarException
    {
        return match (true) {
            $status === 401, $status === 403 => new CalendarException('Geen toegang tot de agenda. Controleer de machtiging Calendars.ReadWrite voor deze mailbox.', 424, 'graph_forbidden'),
            $status === 404 => new CalendarException('Agenda of mailbox niet gevonden.', 424, 'graph_not_found'),
            $status === 429 => new CalendarException('Microsoft vraagt om even te wachten; volgende ronde opnieuw.', 429, 'rate_limited'),
            default => new CalendarException("Microsoft Graph gaf een fout ({$status}).", 424, 'graph_error'),
        };
    }

    public function forgetToken(CalendarSettings $config): void
    {
        Cache::forget($this->cacheKey($config));
    }

    private function token(CalendarSettings $config): string
    {
        $key = $this->cacheKey($config);
        $cached = Cache::get($key);
        if (is_string($cached)) {
            return $cached;
        }
        try {
            $response = Http::asForm()->timeout(15)->post(self::LOGIN.'/'.rawurlencode($config->tenantId).'/oauth2/v2.0/token', [
                'client_id' => $config->clientId,
                'client_secret' => $config->clientSecret,
                'scope' => 'https://graph.microsoft.com/.default',
                'grant_type' => 'client_credentials',
            ]);
        } catch (ConnectionException) {
            throw new CalendarException('Microsoft is niet bereikbaar', 424, 'graph_auth');
        }
        $token = $response->json('access_token');
        if (! $response->successful() || ! is_string($token)) {
            $code = $this->errorCode($response);
            throw new CalendarException("Aanmelden bij Microsoft mislukt ({$code}). Controleer tenant, client-id en clientgeheim.", 424, 'graph_auth');
        }
        $expiresIn = $response->json('expires_in');
        Cache::put($key, $token, max(60, (is_numeric($expiresIn) ? (int) $expiresIn : 3600) - 120));

        return $token;
    }

    private function errorCode(Response $response): string
    {
        $codes = $response->json('error_codes');
        $first = is_array($codes) ? ($codes[0] ?? null) : null;
        $error = $response->json('error');

        return is_scalar($first) ? (string) $first : (is_string($error) ? $error : (string) $response->status());
    }

    private function cacheKey(CalendarSettings $config): string
    {
        return 'graph-calendar-token:'.hash('sha256', $config->tenantId.'|'.$config->clientId.'|'.$config->clientSecret);
    }
}
