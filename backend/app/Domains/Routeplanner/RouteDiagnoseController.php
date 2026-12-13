<?php

namespace App\Domains\Routeplanner;

use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * GET /api/roads/diagnose: what the server can and cannot do for the preload, so a stuck loading shows its cause without
 * server logs: can this container reach Overpass, does the queue take jobs, does a large cache value round-trip.
 */
final class RouteDiagnoseController
{
    public function __invoke(): JsonResponse
    {
        return new JsonResponse(['overpass' => $this->overpass(), 'queue' => $this->queue(), 'cache' => $this->cache()]);
    }

    /**
     * @return array<string, string>
     */
    private function overpass(): array
    {
        $result = [];
        $urls = config('routeplanner.overpass_urls');
        foreach (is_array($urls) ? $urls : [] as $url) {
            if (! is_string($url)) {
                continue;
            }
            $host = (string) parse_url($url, PHP_URL_HOST);
            try {
                $answer = Http::timeout(8)->withHeaders(['User-Agent' => 'Hardlooptool-routeplanner'])->get(str_replace('/interpreter', '/status', $url));
                $result[$host] = $answer->successful() ? 'ok' : 'HTTP '.$answer->status();
            } catch (Throwable $error) {
                $result[$host] = mb_substr($error->getMessage(), 0, 120);
            }
        }

        return $result;
    }

    /**
     * @return array{waiting: int|null, oldestWaitingSeconds: int|null, failed: list<string>}
     */
    private function queue(): array
    {
        try {
            $waiting = DB::table('jobs')->count();
            $oldest = DB::table('jobs')->min('available_at');
            $failed = DB::table('failed_jobs')->orderByDesc('id')->limit(3)->pluck('exception')
                ->map(static fn (mixed $text): string => mb_substr(strtok(is_string($text) ? $text : '', "\n") ?: '', 0, 160))
                ->all();

            return ['waiting' => $waiting, 'oldestWaitingSeconds' => is_numeric($oldest) ? max(0, now()->getTimestamp() - (int) $oldest) : null, 'failed' => array_values($failed)];
        } catch (Throwable) {
            return ['waiting' => null, 'oldestWaitingSeconds' => null, 'failed' => []];
        }
    }

    private function cache(): string
    {
        try {
            $value = str_repeat('x', 1_500_000);
            Cache::put('route-diagnose', $value, 60);

            return Cache::get('route-diagnose') === $value ? 'ok' : 'schrijven lukt, teruglezen niet';
        } catch (Throwable $error) {
            return mb_substr($error->getMessage(), 0, 160);
        }
    }
}
