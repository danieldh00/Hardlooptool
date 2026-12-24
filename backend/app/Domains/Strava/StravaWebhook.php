<?php

namespace App\Domains\Strava;

use App\Domains\Activities\ActivityWriter;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Integrations\IntegrationStore;
use App\Support\Sync\RecordMeta;

/**
 * Strava webhook: Strava calls the app when an activity is added, changed or removed. Strava does not sign
 * its messages and the subscription and athlete ids are not secret, so a message only arrives on the secret
 * callback URL and a destructive one (delete, access revoked) is verified at Strava first.
 */
final class StravaWebhook
{
    public const DEBOUNCE_SECONDS = 20;

    public function __construct(
        private readonly StravaClient $client,
        private readonly StravaConfig $config,
        private readonly IntegrationStore $store,
        private readonly ActivityWriter $writer,
        private readonly IntegrationLog $log,
    ) {}

    /**
     * @return array{id: int|string, callback: string}
     */
    public function enable(string $baseUrl): array
    {
        $this->client->freshTokens();
        $callback = rtrim($baseUrl, '/').'/api/strava/webhook/'.$this->config->webhookToken();
        if (! str_starts_with($callback, 'https://')) {
            throw new StravaException('Automatisch bijwerken kan alleen via het publieke https-adres van de app.', 409, 'needs_https');
        }
        $current = $this->info();
        if ($current !== null) {
            return $current;
        }
        $subscription = $this->takeOver($callback) ?? $this->client->createSubscription($callback, $this->config->webhookToken());
        $this->store->put('strava-webhook', ['id' => $subscription['id'], 'callback' => $callback]);
        $this->log->write('strava', 'info', 'Automatisch bijwerken (webhook) aangezet.');

        return ['id' => $subscription['id'], 'callback' => $callback];
    }

    /**
     * Strava allows one subscription per API app. One that already points here is reused; one from an earlier
     * version of this app (same host, other URL) is removed so a new one can be made. Another host is left alone.
     *
     * @return array{id: int}|null null when a new subscription can be made
     */
    private function takeOver(string $callback): ?array
    {
        $existing = $this->client->currentSubscription();
        if ($existing === null) {
            return null;
        }
        if ($existing['callback'] === $callback) {
            return ['id' => $existing['id']];
        }
        $host = parse_url($existing['callback'], PHP_URL_HOST);
        if (! is_string($host) || $host !== parse_url($callback, PHP_URL_HOST)) {
            throw new StravaException('Een andere app ('.(is_string($host) ? $host : 'onbekend').') gebruikt automatisch bijwerken al met deze Strava-API-app. Zet het daar eerst uit.', 409, 'subscription_taken');
        }
        $this->client->deleteSubscription($existing['id']);
        $this->log->write('strava', 'info', 'Oud webhook-abonnement van een eerdere versie van de app verwijderd.');

        return null;
    }

    public function disable(): void
    {
        $info = $this->info();
        if ($info !== null) {
            try {
                $this->client->deleteSubscription($info['id']);
            } catch (StravaException $e) {
                $this->log->write('strava', 'warn', 'Webhook verwijderen bij Strava mislukt: '.$e->getMessage());
            }
        }
        $this->store->forget('strava-webhook');
    }

    /**
     * Handles one message; true when it was ours and handled. A change only schedules a sync.
     *
     * @param  array<mixed, mixed>  $event
     */
    public function handle(array $event): bool
    {
        $info = $this->info();
        $tokens = $this->client->tokens();
        $athlete = is_array($tokens) ? ($tokens['athlete'] ?? null) : null;
        $athleteId = is_array($athlete) ? ($athlete['id'] ?? null) : null;
        if ($info === null || ! is_scalar($athleteId)
            || ! is_scalar($event['subscription_id'] ?? null) || (string) $event['subscription_id'] !== (string) $info['id']
            || ! is_scalar($event['owner_id'] ?? null) || (string) $event['owner_id'] !== (string) $athleteId) {
            return false;
        }
        $objectType = $event['object_type'] ?? null;
        $updates = $event['updates'] ?? null;
        if ($objectType === 'athlete') {
            if (is_array($updates) && ($updates['authorized'] ?? null) === 'false') {
                return $this->forgetWhenRevoked();
            }

            return false;
        }
        $objectId = $event['object_id'] ?? null;
        if ($objectType !== 'activity' || ! is_scalar($objectId) || preg_match('/^\d{1,20}$/', (string) $objectId) !== 1) {
            return false;
        }
        if (($event['aspect_type'] ?? null) === 'delete') {
            return $this->deleteWhenGone('strava-'.$objectId);
        }
        SyncStravaJob::dispatch()->delay(now()->addSeconds(self::DEBOUNCE_SECONDS));

        return true;
    }

    /**
     * @return array{id: int|string, callback: string}|null
     */
    private function info(): ?array
    {
        $info = $this->store->get('strava-webhook');
        $id = $info['id'] ?? null;
        $callback = $info['callback'] ?? null;

        return (is_int($id) || is_string($id)) && is_string($callback) ? ['id' => $id, 'callback' => $callback] : null;
    }

    /** Access revoked on strava.com? Only forget the connection when Strava itself now refuses the token. */
    private function forgetWhenRevoked(): bool
    {
        try {
            $this->client->get($this->client->freshTokens(), '/athlete');

            return false;
        } catch (StravaException $e) {
            if (! in_array($e->errorCode, ['not_connected', 'strava_error'], true)) {
                throw $e;
            }
            $this->client->forgetTokens();
            $this->log->write('strava', 'warn', 'Toegang is op strava.com ingetrokken: koppeling vergeten.');

            return true;
        }
    }

    /** Tombstone only when Strava really no longer knows the activity. */
    private function deleteWhenGone(string $id): bool
    {
        $known = $this->writer->existing([$id])[$id] ?? null;
        if ($known === null || $known['deleted']) {
            return true;
        }
        if ($this->client->get($this->client->freshTokens(), '/activities/'.substr($id, 7), allow404: true) !== null) {
            return false;
        }
        $this->writer->write([['id' => $id, 'updatedAt' => max(RecordMeta::nowMs(), $known['updatedAt'] + 1), 'deleted' => true]]);
        $this->log->write('strava', 'info', 'Loopje is bij Strava verwijderd en hier ook weggehaald.');

        return true;
    }
}
