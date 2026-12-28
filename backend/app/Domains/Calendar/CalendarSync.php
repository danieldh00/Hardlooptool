<?php

namespace App\Domains\Calendar;

use App\Domains\Integrations\IntegrationLog;
use App\Domains\Integrations\IntegrationStore;
use App\Domains\Sync\SyncService;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Support\Facades\Cache;

/**
 * Keeps the shared Microsoft 365 calendar equal to the planning. Only events the app created itself are ever
 * changed or deleted (state key `graph`: `trainingId|day` to event id and hash). One run at a time.
 */
final class CalendarSync
{
    private const MAX_CHANGES = 100;

    private const LOCK_WAIT_SECONDS = 10;

    private const TIME_ZONE = 'Europe/Amsterdam';

    public function __construct(
        private readonly CalendarConfig $config,
        private readonly GraphCalendarClient $graph,
        private readonly IntegrationStore $store,
        private readonly IntegrationLog $log,
        private readonly SyncService $sync,
    ) {}

    /**
     * @return array{configured: bool, created?: int, updated?: int, deleted?: int}
     */
    public function run(): array
    {
        $config = $this->config->get();
        if ($config === null) {
            return ['configured' => false];
        }

        return $this->exclusive(fn (): array => $this->doRun($config));
    }

    /**
     * Runs one calendar action at a time: a round that is still busy would otherwise create events after a disconnect.
     *
     * @template T
     *
     * @param  callable(): T  $action
     * @return T
     */
    private function exclusive(callable $action): mixed
    {
        $lock = Cache::lock('calendar-sync', 300);
        try {
            $lock->block(self::LOCK_WAIT_SECONDS);
        } catch (LockTimeoutException) {
            throw new CalendarException('De agenda wordt al bijgewerkt. Probeer het zo opnieuw.', 409, 'busy');
        }
        try {
            return $action();
        } finally {
            $lock->release();
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function status(): array
    {
        $config = $this->config->get();
        $state = $this->state();

        return [
            'configured' => $config !== null,
            'source' => $config !== null ? 'app' : null,
            'mailbox' => $config?->mailbox,
            'secretExpires' => $config?->secretExpires,
            'lastSync' => $state['lastSync'] ?? null,
            'lastError' => $state['lastError'] ?? null,
            'events' => count($state['events']),
        ];
    }

    /**
     * Events in the calendar for 7 days from $start, for the "this week" screen.
     *
     * @return array{configured: bool, events: list<array<string, mixed>>}
     */
    public function week(string $start): array
    {
        $config = $this->config->get();
        if ($config === null) {
            return ['configured' => false, 'events' => []];
        }
        $ours = [];
        foreach ($this->state()['events'] as $mapped) {
            $ours[$mapped['id']] = true;
        }
        $query = http_build_query([
            'startDateTime' => $start.'T00:00:00',
            'endDateTime' => EventPlanner::addDays($start, 7).'T00:00:00',
            '$select' => 'subject,start,end,isAllDay,showAs,isCancelled,sensitivity',
            '$orderby' => 'start/dateTime',
            '$top' => '200',
        ]);
        $r = $this->graph->call($config, 'GET', $this->graph->calendarPath($config).'/calendarView?'.$query, null, ['Prefer' => 'outlook.timezone="W. Europe Standard Time"']);
        if ($r['status'] !== 200) {
            throw $this->graph->failure($r['status']);
        }
        $value = $r['data']['value'] ?? [];
        $events = [];
        foreach (is_array($value) ? $value : [] as $e) {
            if (! is_array($e) || ($e['isCancelled'] ?? false) === true) {
                continue;
            }
            $allDay = ($e['isAllDay'] ?? false) === true;
            $startAt = is_array($e['start'] ?? null) && is_string($e['start']['dateTime'] ?? null) ? $e['start']['dateTime'] : '';
            $endAt = is_array($e['end'] ?? null) && is_string($e['end']['dateTime'] ?? null) ? $e['end']['dateTime'] : '';
            $private = in_array($e['sensitivity'] ?? null, ['private', 'confidential'], true);
            $subject = is_string($e['subject'] ?? null) && $e['subject'] !== '' ? $e['subject'] : '(geen onderwerp)';
            $events[] = [
                'day' => substr($startAt, 0, 10),
                'endDay' => substr($endAt, 0, 10),
                'start' => $allDay ? null : substr($startAt, 11, 5),
                'end' => $allDay ? null : substr($endAt, 11, 5),
                // Private events: only that something is there, not what.
                'subject' => $private ? 'Bezet' : mb_substr($subject, 0, 120),
                'allDay' => $allDay,
                'free' => ($e['showAs'] ?? null) === 'free',
                'ours' => is_string($e['id'] ?? null) && isset($ours[$e['id']]),
            ];
        }

        return ['configured' => true, 'events' => $events];
    }

    /**
     * Stores new settings after a read test of the calendar. Returns the calendar name.
     *
     * @param  array<mixed, mixed>  $input
     */
    public function configure(array $input): ?string
    {
        $config = $this->config->clean($input);
        $this->graph->forgetToken($config);
        $r = $this->graph->call($config, 'GET', $this->graph->calendarPath($config).'?$select=name');
        if ($r['status'] !== 200) {
            $failure = $this->graph->failure($r['status']);
            throw new CalendarException($failure->getMessage(), 422, $failure->errorCode);
        }
        $this->config->save($config);
        $this->saveState(['events' => []]);
        $this->log->write('graph', 'info', 'Agenda gekoppeld.');
        $name = $r['data']['name'] ?? null;

        return is_string($name) ? $name : null;
    }

    /**
     * Stores settings made by the automatic setup (no read test: the new permission takes a moment at Microsoft).
     *
     * @param  array<mixed, mixed>  $settings
     */
    public function saveProvisioned(array $settings): void
    {
        $config = $this->config->clean($settings);
        $this->graph->forgetToken($config);
        $this->config->save($config);
        $this->saveState(['events' => []]);
        $this->log->write('graph', 'info', 'Agenda automatisch ingericht.');
    }

    /**
     * Removes future events the app made, then forgets the connection. Also when removing fails: with an expired secret
     * disconnecting would otherwise be impossible. Returns how many events stay behind in the calendar.
     */
    public function disconnect(): int
    {
        return $this->exclusive(fn (): int => $this->doDisconnect());
    }

    private function doDisconnect(): int
    {
        $config = $this->config->get();
        $state = $this->state();
        $left = 0;
        if ($config !== null) {
            $today = $this->today();
            foreach ($state['events'] as $mapped) {
                if ($mapped['day'] < $today) {
                    continue;
                }
                try {
                    $r = $this->graph->call($config, 'DELETE', $this->graph->mailboxPath($config).'/events/'.rawurlencode($mapped['id']));
                    if ($r['status'] !== 204 && $r['status'] !== 404) {
                        throw $this->graph->failure($r['status']);
                    }
                } catch (CalendarException $e) {
                    $left++;
                    $this->log->write('graph', 'warn', 'Afspraak verwijderen mislukt: '.$e->getMessage());
                }
            }
            $this->graph->forgetToken($config);
        }
        $this->config->remove();
        $this->store->forget('graph');
        $this->log->write('graph', 'info', $left === 0 ? 'Agenda ontkoppeld.' : "Agenda ontkoppeld; {$left} afspraken staan er nog in.");

        return $left;
    }

    /**
     * @return array{configured: bool, created: int, updated: int, deleted: int}
     */
    private function doRun(CalendarSettings $config): array
    {
        $state = $this->state();
        $today = $this->today();
        $from = EventPlanner::addDays($today, -EventPlanner::PAST_DAYS);
        $appUrl = $this->appUrl();
        $snapshot = $this->sync->snapshot();
        $trainings = $this->records($snapshot['trainings'] ?? null);
        $history = $this->records($snapshot['history'] ?? null);
        $desired = EventPlanner::desired($trainings, $history, $today, self::TIME_ZONE, $appUrl);
        $counts = ['created' => 0, 'updated' => 0, 'deleted' => 0];

        try {
            $changes = $this->reconcile($config, $state, $desired, $from, $counts);
            foreach ($state['events'] as $key => $mapped) {
                if (isset($desired[$key])) {
                    continue;
                }
                if ($mapped['day'] < $from) {
                    unset($state['events'][$key]); // past: leave in the calendar, stop following

                    continue;
                }
                if ($changes++ >= self::MAX_CHANGES) {
                    break;
                }
                $r = $this->graph->call($config, 'DELETE', $this->graph->mailboxPath($config).'/events/'.rawurlencode($mapped['id']));
                if ($r['status'] !== 204 && $r['status'] !== 404) {
                    throw $this->graph->failure($r['status']);
                }
                unset($state['events'][$key]);
                $counts['deleted']++;
            }
            foreach ($desired as $key => $want) {
                $mapped = $state['events'][$key] ?? null;
                if ($mapped !== null && $mapped['hash'] === $want['hash']) {
                    continue;
                }
                if ($changes++ >= self::MAX_CHANGES) {
                    break;
                }
                if ($mapped !== null) {
                    $r = $this->graph->call($config, 'PATCH', $this->graph->mailboxPath($config).'/events/'.rawurlencode($mapped['id']), $want['event']);
                    if ($r['status'] === 200) {
                        $state['events'][$key] = ['id' => $mapped['id'], 'hash' => $want['hash'], 'day' => $want['day']];
                        $counts['updated']++;

                        continue;
                    }
                    if ($r['status'] !== 404) {
                        throw $this->graph->failure($r['status']);
                    }
                    // Deleted by hand: create it again.
                }
                $r = $this->graph->call($config, 'POST', $this->graph->calendarPath($config).'/events', $want['event']);
                $id = $r['data']['id'] ?? null;
                if ($r['status'] !== 201 || ! is_string($id)) {
                    throw $this->graph->failure($r['status']);
                }
                $state['events'][$key] = ['id' => $id, 'hash' => $want['hash'], 'day' => $want['day']];
                $counts['created']++;
            }
            $state['lastSync'] = (int) (microtime(true) * 1000);
            $state['lastError'] = null;
        } catch (CalendarException $e) {
            $state['lastError'] = ['at' => (int) (microtime(true) * 1000), 'message' => $e->getMessage()];
            $this->saveState($state);
            $this->log->write('graph', 'error', 'Agenda bijwerken mislukt: '.$e->getMessage());
            throw $e;
        }
        $this->saveState($state);
        if (array_sum($counts) > 0) {
            $this->log->write('graph', 'info', "Agenda bijgewerkt: {$counts['created']} nieuw, {$counts['updated']} gewijzigd, {$counts['deleted']} verwijderd.");
        }

        return ['configured' => true] + $counts;
    }

    /**
     * Looks at what is really in the calendar before anything is created, so a lost or reset state (new connection,
     * events from the previous app) never leads to double events. Events of ours are recognised by subject
     * ("🏃 Hardlopen: <name>", see EventPlanner::subject) and day. Per planned training the first matching event is adopted (the stored one
     * first); extra copies are deleted. Stored events that are gone from the calendar are forgotten, so they are
     * made again. Events that match no planned training are left alone. Returns the number of changes made.
     *
     * @param  array{events: array<string, array{id: string, hash: string, day: string}>}  $state
     * @param  array<string, array{day: string, event: array<string, mixed>, hash: string}>  $desired
     * @param  array{created: int, updated: int, deleted: int}  $counts
     */
    private function reconcile(CalendarSettings $config, array &$state, array $desired, string $from, array &$counts): int
    {
        $remote = $this->listOurEvents($config, $from);
        if ($remote === null) {
            return 0;
        }
        $changes = 0;
        $wanted = [];
        foreach ($desired as $key => $want) {
            $wanted[self::identity(is_string($want['event']['subject'] ?? null) ? $want['event']['subject'] : '', $want['day'])][] = $key;
        }
        $byIdentity = [];
        foreach ($remote as $e) {
            $byIdentity[self::identity($e['subject'], $e['day'])][] = $e['id'];
        }
        $remoteIds = array_column($remote, 'id');
        foreach ($state['events'] as $key => $mapped) {
            if ($mapped['day'] >= $from && ! in_array($mapped['id'], $remoteIds, true) && isset($desired[$key])) {
                unset($state['events'][$key]); // deleted by hand: made again below
            }
        }
        foreach ($wanted as $identity => $keys) {
            $ids = $byIdentity[$identity] ?? [];
            $used = [];
            foreach ($keys as $key) {
                $stored = $state['events'][$key]['id'] ?? null;
                if (is_string($stored) && in_array($stored, $ids, true)) {
                    $used[$stored] = true;
                }
            }
            foreach ($keys as $key) {
                if (isset($state['events'][$key])) {
                    continue;
                }
                foreach ($ids as $id) {
                    if (! isset($used[$id])) {
                        $used[$id] = true;
                        // Empty hash: the next step brings the adopted event up to date with a PATCH.
                        $state['events'][$key] = ['id' => $id, 'hash' => '', 'day' => $desired[$key]['day']];
                        break;
                    }
                }
            }
            foreach ($ids as $id) {
                if (isset($used[$id])) {
                    continue;
                }
                if ($changes++ >= self::MAX_CHANGES) {
                    break 2;
                }
                $r = $this->graph->call($config, 'DELETE', $this->graph->mailboxPath($config).'/events/'.rawurlencode($id));
                if ($r['status'] !== 204 && $r['status'] !== 404) {
                    throw $this->graph->failure($r['status']);
                }
                $counts['deleted']++;
            }
        }

        return $changes;
    }

    /** The training name in the subject plus the day: the identity of a planned training in the calendar. */
    private static function identity(string $subject, string $day): string
    {
        return mb_strtolower(EventPlanner::nameFromSubject($subject) ?? $subject).'|'.$day;
    }

    /**
     * Events from the app in the planning window, or null when the list is incomplete (then nothing is concluded from it).
     *
     * @return list<array{id: string, subject: string, day: string}>|null
     */
    private function listOurEvents(CalendarSettings $config, string $from): ?array
    {
        $query = http_build_query([
            'startDateTime' => $from.'T00:00:00',
            'endDateTime' => EventPlanner::addDays($this->today(), EventPlanner::AHEAD_DAYS + 1).'T00:00:00',
            '$select' => 'id,subject,start,isCancelled',
            '$top' => '200',
        ]);
        $path = $this->graph->calendarPath($config).'/calendarView?'.$query;
        $out = [];
        for ($page = 0; $page < 10; $page++) {
            $r = $this->graph->call($config, 'GET', $path, null, ['Prefer' => 'outlook.timezone="W. Europe Standard Time"']);
            if ($r['status'] !== 200) {
                throw $this->graph->failure($r['status']);
            }
            $value = $r['data']['value'] ?? [];
            foreach (is_array($value) ? $value : [] as $e) {
                $subject = is_array($e) && is_string($e['subject'] ?? null) ? $e['subject'] : '';
                $startAt = is_array($e) && is_array($e['start'] ?? null) && is_string($e['start']['dateTime'] ?? null) ? $e['start']['dateTime'] : '';
                if (! is_array($e) || ! is_string($e['id'] ?? null) || ($e['isCancelled'] ?? false) === true
                    || EventPlanner::nameFromSubject($subject) === null || $startAt === '') {
                    continue;
                }
                $out[] = ['id' => $e['id'], 'subject' => $subject, 'day' => substr($startAt, 0, 10)];
            }
            $next = $r['data']['@odata.nextLink'] ?? null;
            if (! is_string($next)) {
                return $out;
            }
            $pos = strpos($next, '/v1.0');
            if (! str_starts_with($next, 'https://graph.microsoft.com/') || $pos === false) {
                return null;
            }
            $path = substr($next, $pos + 5);
        }

        return null;
    }

    /**
     * @return array{events: array<string, array{id: string, hash: string, day: string}>, lastSync?: int|null, lastError?: array{at: int, message: string}|null}
     */
    private function state(): array
    {
        $raw = $this->store->get('graph');
        $events = [];
        $stored = is_array($raw) && is_array($raw['events'] ?? null) ? $raw['events'] : [];
        foreach ($stored as $key => $mapped) {
            if (is_string($key) && is_array($mapped) && is_string($mapped['id'] ?? null) && is_string($mapped['hash'] ?? null) && is_string($mapped['day'] ?? null)) {
                $events[$key] = ['id' => $mapped['id'], 'hash' => $mapped['hash'], 'day' => $mapped['day']];
            }
        }
        $state = ['events' => $events];
        if (is_array($raw) && is_numeric($raw['lastSync'] ?? null)) {
            $state['lastSync'] = (int) $raw['lastSync'];
        }
        $error = is_array($raw) ? ($raw['lastError'] ?? null) : null;
        if (is_array($error) && is_numeric($error['at'] ?? null) && is_string($error['message'] ?? null)) {
            $state['lastError'] = ['at' => (int) $error['at'], 'message' => $error['message']];
        }

        return $state;
    }

    /**
     * @param  array<mixed, mixed>  $state
     */
    private function saveState(array $state): void
    {
        $this->store->put('graph', $state);
    }

    private function today(): string
    {
        return CarbonImmutable::now(self::TIME_ZONE)->format('Y-m-d');
    }

    private function appUrl(): string
    {
        $url = config('app.url');

        return is_string($url) && str_starts_with($url, 'https://') ? rtrim($url, '/') : '';
    }

    /**
     * @return list<array<mixed, mixed>>
     */
    private function records(mixed $value): array
    {
        return is_array($value) ? array_values(array_filter($value, 'is_array')) : [];
    }
}
