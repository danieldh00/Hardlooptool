<?php

namespace App\Domains\Segments;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** The user's own segments (table segments). Times on them are worked out on the device, from the GPS lines. */
final class Segments
{
    public const MAX = 200;

    /**
     * @return list<array{id: string, name: string, sport: string, distance: int, points: string}>
     */
    public function all(): array
    {
        $out = [];
        foreach (DB::table('segments')->select(['id', 'name', 'sport', 'distance_m', 'points'])->orderBy('name')->orderBy('id')->get() as $row) {
            if (is_string($row->id) && is_string($row->name) && is_string($row->sport) && is_string($row->points)) {
                $out[] = ['id' => $row->id, 'name' => $row->name, 'sport' => $row->sport, 'distance' => is_numeric($row->distance_m) ? (int) $row->distance_m : 0, 'points' => $row->points];
            }
        }

        return $out;
    }

    public function count(): int
    {
        return DB::table('segments')->count();
    }

    public function add(string $name, string $sport, int $distance, string $points): string
    {
        $id = (string) Str::uuid();
        DB::table('segments')->insert(['id' => $id, 'name' => $name, 'sport' => $sport, 'distance_m' => $distance, 'points' => $points, 'created_at' => now()]);

        return $id;
    }

    public function remove(string $id): bool
    {
        return DB::table('segments')->where('id', $id)->delete() > 0;
    }
}
