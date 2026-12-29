<?php

namespace App\Domains\Watch;

use App\Domains\Garmin\FitFile;

/**
 * Writes a FIT file, Garmin's own format for workouts and courses. Every message gets its own definition when its fields
 * change, so the caller only lists values. Format: Garmin's "Flexible and Interoperable Data Transfer Protocol"; the
 * reader of the same format is {@see FitFile}.
 */
final class FitWriter
{
    public const ENUM = 0x00;

    public const UINT16 = 0x84;

    public const SINT32 = 0x85;

    public const UINT32 = 0x86;

    public const UINT32Z = 0x8C;

    private const TEXT = 0x07;

    private const PACK = [self::ENUM => ['C', 1], self::UINT16 => ['v', 2], self::SINT32 => ['V', 4], self::UINT32 => ['V', 4], self::UINT32Z => ['V', 4]];

    private const HEADER_SIZE = 14;

    /** Protocol 1.0 and a profile version every watch of the last years knows. */
    private const PROTOCOL = 0x10;

    private const PROFILE = 2132;

    private string $body = '';

    private string $definition = '';

    /**
     * @param  array<int, array{int, int}|string>  $fields  field number => [base type, raw value] or a text
     */
    public function add(int $message, array $fields): self
    {
        $definition = "\x40\x00\x00".pack('vC', $message, count($fields));
        $data = "\x00";
        foreach ($fields as $number => $field) {
            if (is_string($field)) {
                $definition .= pack('CCC', $number, strlen($field) + 1, self::TEXT);
                $data .= $field."\x00";

                continue;
            }
            [$type, $value] = $field;
            [$format, $size] = self::PACK[$type];
            $definition .= pack('CCC', $number, $size, $type);
            $data .= pack($format, $value);
        }
        if ($definition !== $this->definition) {
            $this->body .= $definition;
            $this->definition = $definition;
        }
        $this->body .= $data;

        return $this;
    }

    public function file(): string
    {
        $header = pack('CCvV', self::HEADER_SIZE, self::PROTOCOL, self::PROFILE, strlen($this->body)).'.FIT';
        $file = $header.pack('v', self::crc($header)).$this->body;

        return $file.pack('v', self::crc($file));
    }

    /** Plain signs a watch font has, cut to what fits in a text field of a message. */
    public static function text(string $text, int $bytes = 48): string
    {
        $plain = trim((string) preg_replace('/\s+/u', ' ', strtr($text, ['–' => '-', '—' => '-', '×' => 'x', "\0" => ''])));

        return trim(mb_strcut($plain, 0, $bytes));
    }

    /** CRC-16 (polynomial 0xA001) over the bytes. */
    private static function crc(string $bytes): int
    {
        $crc = 0;
        for ($i = 0, $length = strlen($bytes); $i < $length; $i++) {
            $crc ^= ord($bytes[$i]);
            for ($bit = 0; $bit < 8; $bit++) {
                $crc = ($crc & 1) === 1 ? ($crc >> 1) ^ 0xA001 : $crc >> 1;
            }
        }

        return $crc;
    }
}
