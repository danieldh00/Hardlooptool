<?php

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * Migrations are numbered positionally (0001_, 0002_, ...) and database/laatste-migratie.txt
 * holds the highest number. Two threads adding the same number collide here instead of in production.
 */
final class MigrationNumberingTest extends TestCase
{
    public function test_migrations_are_numbered_consecutively_and_match_the_marker_file(): void
    {
        $dir = dirname(__DIR__, 2).'/database';
        $files = array_map('basename', glob($dir.'/migrations/*.php') ?: []);
        sort($files);

        $numbers = [];
        foreach ($files as $file) {
            $this->assertMatchesRegularExpression('/^\d{4}_[a-z0-9_]+\.php$/', $file);
            $numbers[] = (int) substr($file, 0, 4);
        }

        $this->assertSame(range(1, count($numbers)), $numbers, 'Migration numbers must be 0001..N without gaps or duplicates.');
        $this->assertSame(
            sprintf('%04d', count($numbers)),
            trim((string) file_get_contents($dir.'/laatste-migratie.txt')),
        );
    }
}
