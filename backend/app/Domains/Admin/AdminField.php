<?php

namespace App\Domains\Admin;

/**
 * One field of a collection in the admin API contract. Types: text, textarea, number, integer, boolean, datetime,
 * duration, enum, reference, json (a fixed list: a new type needs a minor contract version).
 */
final readonly class AdminField
{
    /**
     * @param  list<array{value: string, label: string}>|null  $options
     */
    public function __construct(
        public string $name,
        public string $label,
        public string $type,
        public bool $editable = false,
        public bool $required = false,
        public ?int $maxLength = null,
        public int|float|null $min = null,
        public int|float|null $max = null,
        public ?array $options = null,
        public ?string $collection = null,
        public ?string $schemaRef = null,
        public ?string $description = null,
    ) {}

    /**
     * Public description of the field, as published in /meta.
     *
     * @return array<string, mixed>
     */
    public function describe(): array
    {
        $out = ['name' => $this->name, 'label' => $this->label, 'type' => $this->type, 'editable' => $this->editable, 'required' => $this->required];
        foreach (['maxLength' => $this->maxLength, 'min' => $this->min, 'max' => $this->max, 'options' => $this->options, 'collection' => $this->collection, 'schemaRef' => $this->schemaRef, 'description' => $this->description] as $key => $value) {
            if ($value !== null) {
                $out[$key] = $value;
            }
        }

        return $out;
    }
}
