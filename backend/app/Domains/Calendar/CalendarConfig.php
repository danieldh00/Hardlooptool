<?php

namespace App\Domains\Calendar;

use App\Domains\Integrations\IntegrationStore;

/**
 * App registration and mailbox of the shared calendar, encrypted in the integrations table (key `graph-config`).
 * The secret never goes to the browser. Validation ported from cleanConfig in the previous graph.js.
 */
final class CalendarConfig
{
    private const GUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i';

    private const TENANT = '/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9-]+(\.[a-z0-9-]+)+)$/i';

    private const MAILBOX = '/^[^\s@\/?#]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i';

    private const CALENDAR = '/^[A-Za-z0-9=_+\/-]{10,300}$/';

    public function __construct(private readonly IntegrationStore $store) {}

    public function get(): ?CalendarSettings
    {
        $c = $this->store->get('graph-config');
        if ($c === null) {
            return null;
        }
        $text = static fn (string $key): string => is_string($c[$key] ?? null) ? $c[$key] : '';
        $expires = $text('secretExpires');

        return new CalendarSettings($text('tenantId'), $text('clientId'), $text('clientSecret'), $text('mailbox'), $text('calendarId'), $expires !== '' ? $expires : null);
    }

    /**
     * Validates and returns the clean config; throws a 422 CalendarException on bad input.
     *
     * @param  array<mixed, mixed>  $input
     */
    public function clean(array $input): CalendarSettings
    {
        $text = static fn (string $key): string => is_string($input[$key] ?? null) ? trim($input[$key]) : '';
        $c = [
            'tenantId' => $text('tenantId'),
            'clientId' => $text('clientId'),
            'clientSecret' => $text('clientSecret'),
            'mailbox' => mb_strtolower($text('mailbox')),
            'calendarId' => $text('calendarId'),
        ];
        $expires = preg_match('/^\d{4}-\d{2}-\d{2}/', $text('secretExpires')) === 1 ? substr($text('secretExpires'), 0, 10) : null;
        if (preg_match(self::TENANT, $c['tenantId']) !== 1) {
            throw new CalendarException('Ongeldige tenant (id of domein)', 422, 'invalid_request');
        }
        if (preg_match(self::GUID, $c['clientId']) !== 1) {
            throw new CalendarException('Ongeldige client-id (GUID)', 422, 'invalid_request');
        }
        if ($c['clientSecret'] === '' || mb_strlen($c['clientSecret']) > 200) {
            throw new CalendarException('Vul het clientgeheim in', 422, 'invalid_request');
        }
        if (preg_match(self::MAILBOX, $c['mailbox']) !== 1) {
            throw new CalendarException('Ongeldig e-mailadres van de agenda', 422, 'invalid_request');
        }
        if ($c['calendarId'] !== '' && preg_match(self::CALENDAR, $c['calendarId']) !== 1) {
            throw new CalendarException('Ongeldige agenda-id', 422, 'invalid_request');
        }

        return new CalendarSettings($c['tenantId'], $c['clientId'], $c['clientSecret'], $c['mailbox'], $c['calendarId'], $expires);
    }

    public function save(CalendarSettings $config): void
    {
        $this->store->put('graph-config', $config->toArray());
    }

    public function remove(): void
    {
        $this->store->forget('graph-config');
    }
}
