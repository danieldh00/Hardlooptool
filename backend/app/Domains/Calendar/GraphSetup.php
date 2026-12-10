<?php

namespace App\Domains\Calendar;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * Sets the calendar connection up automatically (ported from graphSetup.js): an administrator of the Microsoft 365
 * tenant signs in with a Microsoft code (device code flow), after which the app creates an app registration, a
 * client secret and the application permission Calendars.ReadWrite. The administrator's token is never stored:
 * it is used in the same request that receives it. Only fixed Microsoft hosts.
 */
final class GraphSetup
{
    private const LOGIN = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';

    private const GRAPH = 'https://graph.microsoft.com/v1.0';

    /** Public client "Microsoft Graph Command Line Tools", meant for signing in with Graph admin rights. */
    private const SETUP_CLIENT = '14d82eec-204b-4c2f-b7e8-296a70dab67e';

    private const SCOPES = 'https://graph.microsoft.com/Application.ReadWrite.All https://graph.microsoft.com/AppRoleAssignment.ReadWrite.All https://graph.microsoft.com/Organization.Read.All';

    private const GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';

    private const ROLE = 'Calendars.ReadWrite';

    private const APP_NAME = 'Hardlopen agenda';

    /** Marks an app created by Hardlopen; an app that only has the same name is never touched. */
    private const APP_TAG = 'hardlopen-agenda';

    private const SESSION_SECONDS = 900;

    private const SECRET_MONTHS = 24;

    private const MANUAL_HINT = 'Gebruik anders het handmatige stappenplan (Instellingen → Handmatig instellen).';

    /**
     * @return array{id: string, userCode: string, verificationUri: string, expiresIn: int, interval: int}
     */
    public function start(string $mailbox): array
    {
        $r = $this->post(self::LOGIN.'/devicecode', ['client_id' => $this->clientId(), 'scope' => self::SCOPES]);
        $deviceCode = $r['body']['device_code'] ?? null;
        $userCode = $r['body']['user_code'] ?? null;
        if ($r['status'] !== 200 || ! is_string($deviceCode) || ! is_string($userCode)) {
            throw $this->error($r['status'] === 200 ? 'Microsoft gaf geen inlogcode. '.self::MANUAL_HINT : $this->loginProblem($r['body']));
        }
        $id = Str::random(32);
        $interval = max(5, is_numeric($r['body']['interval'] ?? null) ? (int) $r['body']['interval'] : 5);
        $expiresIn = min(self::SESSION_SECONDS, is_numeric($r['body']['expires_in'] ?? null) ? (int) $r['body']['expires_in'] : self::SESSION_SECONDS);
        Cache::put($this->key($id), ['deviceCode' => $deviceCode, 'interval' => $interval, 'nextPoll' => 0, 'mailbox' => $mailbox], $expiresIn);
        $uri = $r['body']['verification_uri'] ?? null;

        return [
            'id' => $id,
            'userCode' => $userCode,
            'verificationUri' => is_string($uri) && str_starts_with($uri, 'https://') ? $uri : 'https://microsoft.com/devicelogin',
            'expiresIn' => $expiresIn,
            'interval' => $interval,
        ];
    }

    /**
     * One poll. Status `done` carries the new settings; the caller stores them.
     *
     * @return array{status: string, message?: string, settings?: array<string, string>, organization?: string, secretExpires?: string, mailbox?: string}
     */
    public function poll(string $id): array
    {
        $session = Cache::get($this->key($id));
        if (! is_array($session) || ! is_string($session['deviceCode'] ?? null) || ! is_string($session['mailbox'] ?? null)) {
            return ['status' => 'expired', 'message' => 'De inlogsessie bestaat niet meer. Start opnieuw.'];
        }
        $interval = is_int($session['interval'] ?? null) ? $session['interval'] : 5;
        if (is_int($session['nextPoll'] ?? null) && $session['nextPoll'] > time()) {
            return ['status' => 'pending'];
        }
        $session['nextPoll'] = time() + $interval;
        Cache::put($this->key($id), $session, self::SESSION_SECONDS);
        $r = $this->post(self::LOGIN.'/token', ['grant_type' => 'urn:ietf:params:oauth:grant-type:device_code', 'client_id' => $this->clientId(), 'device_code' => $session['deviceCode']]);
        if ($r['status'] !== 200) {
            $code = is_string($r['body']['error'] ?? null) ? $r['body']['error'] : '';
            if ($code === 'authorization_pending') {
                return ['status' => 'pending'];
            }
            if ($code === 'slow_down') {
                $session['interval'] = $interval + 5;
                $session['nextPoll'] = time() + $interval + 5;
                Cache::put($this->key($id), $session, self::SESSION_SECONDS);

                return ['status' => 'pending'];
            }
            Cache::forget($this->key($id));
            if ($code === 'expired_token') {
                return ['status' => 'expired', 'message' => 'De code is verlopen. Start opnieuw.'];
            }
            $description = is_string($r['body']['error_description'] ?? null) ? $r['body']['error_description'] : '';
            if ($code === 'authorization_declined' && ! str_contains($description, 'AADSTS')) {
                return ['status' => 'denied', 'message' => 'De inlog is geweigerd. '.self::MANUAL_HINT];
            }

            return ['status' => 'denied', 'message' => $this->loginProblem($r['body'])];
        }
        $token = $r['body']['access_token'] ?? null;
        if (! is_string($token)) {
            Cache::forget($this->key($id));

            return ['status' => 'denied', 'message' => 'Microsoft gaf geen toegangstoken. '.self::MANUAL_HINT];
        }
        $result = $this->provision($token);
        Cache::forget($this->key($id));

        return [
            'status' => 'done',
            'settings' => ['tenantId' => $result['tenantId'], 'clientId' => $result['clientId'], 'clientSecret' => $result['clientSecret'], 'mailbox' => $session['mailbox'], 'secretExpires' => $result['secretExpires']],
            'organization' => $result['organization'],
            'secretExpires' => $result['secretExpires'],
            'mailbox' => $session['mailbox'],
        ];
    }

    public function cancel(string $id): void
    {
        Cache::forget($this->key($id));
    }

    /**
     * Creates the app, the secret and the permission (or renews the secret of the existing app).
     *
     * @return array{tenantId: string, clientId: string, clientSecret: string, secretExpires: string, organization: string}
     */
    private function provision(string $token): array
    {
        $org = $this->graph($token, 'GET', '/organization?$select=id,displayName', null, 'het opvragen van de organisatie');
        $organization = $this->first($org['value'] ?? null);
        $tenantId = $organization['id'] ?? null;
        if (! is_string($tenantId)) {
            throw $this->error('Microsoft gaf de organisatie niet terug.');
        }
        $resource = $this->graph($token, 'GET', "/servicePrincipals?\$filter=appId eq '".self::GRAPH_APP_ID."'&\$select=id,appRoles", null, 'het opvragen van Microsoft Graph');
        $graphPrincipal = $this->first($resource['value'] ?? null);
        $roleId = null;
        foreach (is_array($graphPrincipal['appRoles'] ?? null) ? $graphPrincipal['appRoles'] : [] as $role) {
            if (is_array($role) && ($role['value'] ?? null) === self::ROLE && is_array($role['allowedMemberTypes'] ?? null) && in_array('Application', $role['allowedMemberTypes'], true)) {
                $roleId = is_string($role['id'] ?? null) ? $role['id'] : null;
            }
        }
        $graphPrincipalId = $graphPrincipal['id'] ?? null;
        if ($roleId === null || ! is_string($graphPrincipalId)) {
            throw $this->error('De machtiging '.self::ROLE.' is niet gevonden in deze Microsoft-omgeving.');
        }

        $existing = $this->graph($token, 'GET', '/applications?$filter='.rawurlencode("displayName eq '".self::APP_NAME."'").'&$select=id,appId,tags', null, 'het zoeken naar de app');
        $found = is_array($existing['value'] ?? null) ? array_values($existing['value']) : [];
        $tagged = count($found) === 1 && is_array($found[0]) && is_array($found[0]['tags'] ?? null) && in_array(self::APP_TAG, $found[0]['tags'], true);
        if (count($found) > 1 || (count($found) === 1 && ! $tagged)) {
            throw new CalendarException('Er bestaat al een app "'.self::APP_NAME.'" die niet door Hardlopen is aangemaakt (of er zijn er meerdere). Hernoem of verwijder die in Entra en probeer opnieuw.', 409, 'graph_setup_failed');
        }
        $application = $found[0] ?? null;
        if (! is_array($application)) {
            $application = $this->graph($token, 'POST', '/applications', [
                'displayName' => self::APP_NAME,
                'signInAudience' => 'AzureADMyOrg',
                'tags' => [self::APP_TAG],
                'requiredResourceAccess' => [['resourceAppId' => self::GRAPH_APP_ID, 'resourceAccess' => [['id' => $roleId, 'type' => 'Role']]]],
            ], 'het aanmaken van de app');
        }
        $appId = $application['appId'] ?? null;
        $objectId = $application['id'] ?? null;
        if (! is_string($appId) || ! is_string($objectId)) {
            throw $this->error('Microsoft gaf de app niet terug.');
        }
        $principals = $this->graph($token, 'GET', "/servicePrincipals?\$filter=appId eq '{$appId}'&\$select=id", null, 'het opvragen van de app-identiteit');
        $principal = $this->first($principals['value'] ?? null)
            ?? $this->graph($token, 'POST', '/servicePrincipals', ['appId' => $appId], 'het aanmaken van de app-identiteit');
        $principalId = $principal['id'] ?? null;
        if (! is_string($principalId)) {
            throw $this->error('Microsoft gaf de app-identiteit niet terug.');
        }
        $this->assignRole($token, $graphPrincipalId, $principalId, $roleId);

        $end = Carbon::now()->addMonths(self::SECRET_MONTHS);
        $password = $this->graph($token, 'POST', "/applications/{$objectId}/addPassword", [
            'passwordCredential' => ['displayName' => 'Hardlopen '.Carbon::now()->format('Y-m-d'), 'endDateTime' => $end->toIso8601String()],
        ], 'het aanmaken van het clientgeheim');
        $secret = $password['secretText'] ?? null;
        if (! is_string($secret)) {
            throw $this->error('Microsoft gaf het clientgeheim niet terug.');
        }
        $name = $organization['displayName'] ?? null;

        return ['tenantId' => $tenantId, 'clientId' => $appId, 'clientSecret' => $secret, 'secretExpires' => $end->toIso8601String(), 'organization' => mb_substr(is_string($name) ? $name : '', 0, 100)];
    }

    private function assignRole(string $token, string $resourceId, string $principalId, string $roleId): void
    {
        $r = $this->request($token, 'POST', "/servicePrincipals/{$resourceId}/appRoleAssignedTo", ['principalId' => $principalId, 'resourceId' => $resourceId, 'appRoleId' => $roleId]);
        $already = $r['status'] === 400 && preg_match('/already exists|MultipleObjects/i', json_encode($r['body']) ?: '') === 1;
        if (! $already) {
            $this->expectOk($r, 'het verlenen van de machtiging '.self::ROLE);
        }
    }

    /**
     * @param  array<string, mixed>|null  $payload
     * @return array<mixed, mixed>
     */
    private function graph(string $token, string $method, string $path, ?array $payload, string $doing): array
    {
        $r = $this->request($token, $method, $path, $payload);
        $this->expectOk($r, $doing);

        return $r['body'];
    }

    /**
     * @param  array{status: int, body: array<mixed, mixed>}  $result
     */
    private function expectOk(array $result, string $doing): void
    {
        if ($result['status'] >= 200 && $result['status'] < 300) {
            return;
        }
        $error = $result['body']['error'] ?? null;
        $code = is_array($error) && is_string($error['code'] ?? null) ? ' ('.mb_substr($error['code'], 0, 60).')' : '';
        if ($result['status'] === 401 || $result['status'] === 403) {
            throw $this->error("Microsoft weigerde {$doing}{$code}. Log in met een account met de rol globale beheerder en probeer opnieuw.");
        }
        throw $this->error("Microsoft gaf een fout bij {$doing} ({$result['status']}){$code}. ".self::MANUAL_HINT);
    }

    /**
     * @param  array<string, mixed>|null  $payload
     * @return array{status: int, body: array<mixed, mixed>}
     */
    private function request(string $token, string $method, string $path, ?array $payload): array
    {
        try {
            $request = Http::timeout(20)->withoutRedirecting()->withToken($token)->asJson();
            $response = $method === 'GET' ? $request->get(self::GRAPH.$path) : $request->post(self::GRAPH.$path, $payload ?? []);
        } catch (ConnectionException) {
            throw $this->error('Microsoft is niet bereikbaar vanaf de server.');
        }
        $body = $response->json();

        return ['status' => $response->status(), 'body' => is_array($body) ? $body : []];
    }

    /**
     * @param  array<string, string>  $params
     * @return array{status: int, body: array<mixed, mixed>}
     */
    private function post(string $url, array $params): array
    {
        try {
            $response = Http::timeout(20)->withoutRedirecting()->asForm()->post($url, $params);
        } catch (ConnectionException) {
            throw $this->error('Microsoft is niet bereikbaar vanaf de server.');
        }
        $body = $response->json();

        return ['status' => $response->status(), 'body' => is_array($body) ? $body : []];
    }

    /**
     * @param  array<mixed, mixed>  $body
     */
    private function loginProblem(array $body): string
    {
        $description = is_string($body['error_description'] ?? null) ? $body['error_description'] : '';
        $code = preg_match('/AADSTS(\d{4,7})/', $description, $m) === 1 ? $m[1] : '';
        $known = [
            '65001' => 'Er is nog geen toestemming gegeven voor de inlog-app. Log in als globale beheerder en geef toestemming voor de organisatie (AADSTS65001).',
            '90094' => 'Er is beheerderstoestemming nodig. Log in als globale beheerder (AADSTS90094).',
            '90095' => 'Er is beheerderstoestemming nodig. Log in als globale beheerder (AADSTS90095).',
            '700016' => 'De inlog-app is niet bekend in deze Microsoft-omgeving (AADSTS700016).',
            '50105' => 'Dit account heeft geen toegang tot de inlog-app (AADSTS50105).',
            '53003' => 'Een beleid voor voorwaardelijke toegang blokkeert deze inlog (AADSTS53003).',
            '50076' => 'Microsoft vraagt meervoudige verificatie (AADSTS50076); rond die af en probeer opnieuw.',
        ];
        $text = $known[$code] ?? ($code !== '' ? "Microsoft weigerde de inlog (AADSTS{$code})." : 'Microsoft weigerde de inlog.');

        return $text.' '.self::MANUAL_HINT;
    }

    /**
     * @return array<mixed, mixed>|null
     */
    private function first(mixed $list): ?array
    {
        $first = is_array($list) ? ($list[0] ?? null) : null;

        return is_array($first) ? $first : null;
    }

    private function error(string $message): CalendarException
    {
        return new CalendarException($message, 424, 'graph_setup_failed');
    }

    private function clientId(): string
    {
        $configured = config('services.microsoft_graph.setup_client_id');

        return is_string($configured) && $configured !== '' ? $configured : self::SETUP_CLIENT;
    }

    private function key(string $id): string
    {
        return 'graph-setup:'.hash('sha256', $id);
    }
}
