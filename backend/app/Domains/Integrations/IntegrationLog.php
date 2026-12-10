<?php

namespace App\Domains\Integrations;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Log of what the connections did. Callers pass short human messages without tokens or secrets.
 */
final class IntegrationLog
{
    public const KEEP_DAYS = 30;

    public function write(string $provider, string $level, string $message): void
    {
        DB::table('integration_log')->insert([
            'id' => (string) Str::uuid(),
            'provider' => $provider,
            'level' => $level === 'error' || $level === 'warn' ? $level : 'info',
            'message' => mb_substr($message, 0, 500),
            'created_at' => now(),
        ]);
    }

    /**
     * @return list<array{level: string, message: string, at: string}>
     */
    public function recent(string $provider, int $limit = 50): array
    {
        $rows = DB::table('integration_log')
            ->where('provider', $provider)
            ->orderByDesc('created_at')
            ->limit($limit)
            ->get(['level', 'message', 'created_at']);

        $out = [];
        foreach ($rows as $row) {
            $out[] = [
                'level' => is_string($row->level) ? $row->level : 'info',
                'message' => is_string($row->message) ? $row->message : '',
                'at' => Carbon::parse(is_string($row->created_at) ? $row->created_at : 'now')->toIso8601String(),
            ];
        }

        return $out;
    }

    public function prune(): int
    {
        return DB::table('integration_log')->where('created_at', '<', now()->subDays(self::KEEP_DAYS))->delete();
    }
}
