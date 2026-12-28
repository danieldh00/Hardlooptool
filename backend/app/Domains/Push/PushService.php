<?php

namespace App\Domains\Push;

use App\Domains\Garmin\GarminKey;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Sync\SyncService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Devices, preferences and sending of push notifications (ported from createNotifier in notify.js). */
final class PushService
{
    public const MAX_DEVICES = 10;

    private const TIME_ZONE = 'Europe/Amsterdam';

    public function __construct(
        private readonly PushState $state,
        private readonly WebPushSender $sender,
        private readonly SyncService $sync,
        private readonly IntegrationLog $log,
        private readonly GarminKey $garminKey,
    ) {}

    /**
     * @return array{publicKey: string, prefs: array<string, mixed>, devices: int}
     */
    public function config(): array
    {
        $state = $this->state->read();

        return ['publicKey' => $state['vapid']['publicKey'], 'prefs' => $state['prefs'], 'devices' => $this->deviceCount()];
    }

    public function subscribe(Subscription $subscription): int
    {
        DB::transaction(function () use ($subscription): void {
            DB::table('push_subscriptions')->upsert(
                [['id' => (string) Str::uuid(), 'endpoint_hash' => hash('sha256', $subscription->endpoint), 'payload' => Crypt::encryptString(json_encode($subscription->toArray(), JSON_THROW_ON_ERROR)), 'created_at' => now()]],
                ['endpoint_hash'],
                ['payload', 'created_at'],
            );
            $excess = DB::table('push_subscriptions')->orderByDesc('created_at')->skip(self::MAX_DEVICES)->pluck('id')->all();
            if ($excess !== []) {
                DB::table('push_subscriptions')->whereIn('id', $excess)->delete();
            }
        });

        return $this->deviceCount();
    }

    public function unsubscribe(string $endpoint): int
    {
        DB::table('push_subscriptions')->where('endpoint_hash', hash('sha256', $endpoint))->delete();

        return $this->deviceCount();
    }

    /**
     * @param  array<mixed, mixed>  $input
     * @return array<string, mixed>
     */
    public function savePrefs(array $input): array
    {
        return $this->state->update(static fn (array $s): array => [...$s, 'prefs' => PushPrefs::clean($input, $s['prefs'])])['prefs'];
    }

    /**
     * @return array{sent: int, removed: int}
     */
    public function test(): array
    {
        return $this->broadcast(['title' => 'Workout tracker', 'body' => 'Testmelding: meldingen werken op dit toestel.', 'url' => '#/settings', 'tag' => 'test']);
    }

    /**
     * Every minute: sends what is due. Marks before sending, so a failing push service does not cause a new
     * attempt every minute.
     *
     * @return array{sent: int, messages: int}
     */
    public function tick(?CarbonImmutable $now = null): array
    {
        $now ??= CarbonImmutable::now();
        if ($this->deviceCount() === 0) {
            return ['sent' => 0, 'messages' => 0];
        }
        $current = $this->state->read();
        if (! DueMessages::mayBeDue($current['prefs'], $current['sent'], $now, self::TIME_ZONE)) {
            return ['sent' => 0, 'messages' => 0];
        }
        $snapshot = $this->sync->snapshot();
        $trainings = $this->records($snapshot['trainings'] ?? null);
        $history = $this->records($snapshot['history'] ?? null);
        $activities = $this->records($snapshot['activities'] ?? null);
        $keyExpiresOn = $this->garminKey->expiresOn();
        $due = ['messages' => [], 'mark' => []];
        $this->state->update(function (array $s) use ($trainings, $history, $activities, $keyExpiresOn, $now, &$due): array {
            $due = DueMessages::compute($trainings, $history, $s['prefs'], $s['sent'], $now, self::TIME_ZONE, $activities, $keyExpiresOn);
            $sent = [...$s['sent'], ...$due['mark']];
            $cutoff = $now->setTimezone(self::TIME_ZONE)->subDays(60)->format('Y-m-d');
            foreach ($sent as $key => $value) {
                $day = str_starts_with($key, 'warn:') ? $value : substr($key, (int) strpos($key, ':') + 1);
                if (is_string($day) && $day < $cutoff) {
                    unset($sent[$key]);
                }
            }

            return [...$s, 'sent' => $sent];
        });
        $total = 0;
        foreach ($due['messages'] as $message) {
            $total += $this->broadcast($message)['sent'];
        }

        return ['sent' => $total, 'messages' => count($due['messages'])];
    }

    /**
     * @param  array{title: string, body: string, url: string, tag: string}  $message
     * @return array{sent: int, removed: int}
     */
    private function broadcast(array $message): array
    {
        $vapid = $this->state->read()['vapid'];
        $sent = 0;
        $gone = [];
        foreach (DB::table('push_subscriptions')->get(['id', 'payload']) as $row) {
            $subscription = $this->decode($row->payload);
            if ($subscription === null) {
                $gone[] = $row->id;

                continue;
            }
            try {
                $result = $this->sender->send($subscription, $vapid, $this->subject(), $message);
            } catch (\Throwable $e) {
                $this->log->write('push', 'warn', 'Pushmelding versturen mislukt: '.get_class($e));

                continue;
            }
            if ($result === 'sent') {
                $sent++;
            } elseif ($result === 'gone') {
                $gone[] = $row->id;
            } else {
                $this->log->write('push', 'warn', 'Pushmelding geweigerd door '.$subscription->host());
            }
        }
        if ($gone !== []) {
            DB::table('push_subscriptions')->whereIn('id', $gone)->delete();
        }
        if ($sent > 0 || $gone !== []) {
            $this->log->write('push', 'info', "Melding verstuurd naar {$sent} toestel(len), ".count($gone).' abonnement(en) opgeruimd.');
        }

        return ['sent' => $sent, 'removed' => count($gone)];
    }

    private function decode(mixed $payload): ?Subscription
    {
        if (! is_string($payload)) {
            return null;
        }
        try {
            $data = json_decode(Crypt::decryptString($payload), true, 8, JSON_THROW_ON_ERROR);
        } catch (\Throwable) {
            return null;
        }

        return is_array($data) ? Subscription::fromInput($data) : null;
    }

    private function deviceCount(): int
    {
        return DB::table('push_subscriptions')->count();
    }

    /** VAPID subject: the https address of the app (Apple refuses anything but mailto: or https:). */
    private function subject(): string
    {
        $url = config('app.url');

        return is_string($url) && str_starts_with($url, 'https://') ? rtrim($url, '/') : 'mailto:hardlopen@localhost.invalid';
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function records(mixed $value): array
    {
        /** @var list<array<string, mixed>> $records  the snapshot holds JSON objects */
        $records = is_array($value) ? array_values(array_filter($value, 'is_array')) : [];

        return $records;
    }
}
