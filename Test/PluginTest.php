<?php

require_once 'tests/units/Base.php';

use Kanboard\Plugin\Lull\Model\SaverRegistry;
use Kanboard\Plugin\LullAquarium\Plugin;
use KanboardTests\units\Base;

class PluginTest extends Base
{
    private const ROOT = __DIR__.'/..';

    private function json(string $file): array
    {
        return json_decode((string) file_get_contents(self::ROOT.'/'.$file), true);
    }

    private function entries(): array
    {
        (new Plugin($this->container))->initialize();
        $listeners = $this->container['hook']->getListeners('lull:screensavers');
        $this->assertCount(1, $listeners, 'one listener on lull:screensavers');
        return $listeners[0]();
    }

    public function testMetadata(): void
    {
        $plugin = new Plugin($this->container);
        $json = $this->json('plugin.json');
        $this->assertSame('LullAquarium', $plugin->getPluginName());
        $this->assertSame($json['name'], $plugin->getPluginName());
        $this->assertSame($json['version'], $plugin->getPluginVersion());
        $this->assertSame($json['kanboard_version'], $plugin->getCompatibleVersion());
        $this->assertSame('MIT', $plugin->getPluginLicense());
        $this->assertNotEmpty($plugin->getPluginDescription());
        $this->assertDoesNotMatchRegularExpression(
            "/function getPluginVersion\\(\\)[^{]*\\{[^}]*'\\d+\\.\\d+/",
            (string) file_get_contents(self::ROOT.'/Plugin.php'),
            'getPluginVersion() reads plugin.json; the version lives only there'
        );
    }

    public function testRequiresLullInTheShapeModMenuReads(): void
    {
        $json = $this->json('plugin.json');
        $this->assertSame(['Lull'], array_column($json['requires'], 'plugin'));
        $this->assertMatchesRegularExpression('/^\d+\.\d+\.\d+$/', $json['requires'][0]['min_version']);
        $this->assertNotEmpty($json['requires'][0]['reason']);
    }

    public function testRegistersTheAquariumWithLull(): void
    {
        $entries = $this->entries();
        $this->assertCount(1, $entries);
        $entry = $entries[0];
        $this->assertSame([
            'id' => 'aquarium',
            'name' => 'Aquarium',
            'module' => 'plugins/LullAquarium/Assets/js/aquarium.js',
            'thumbnail' => 'plugins/LullAquarium/Assets/img/aquarium.png',
            'spec' => 'plugins/LullAquarium/spec.json',
            'version' => $this->json('plugin.json')['version'],
        ], $entry);
    }

    public function testEveryRegisteredFileShipsWithThePlugin(): void
    {
        $entry = $this->entries()[0];
        foreach (['module', 'thumbnail', 'spec'] as $kind) {
            $this->assertMatchesRegularExpression('#^plugins/LullAquarium/[A-Za-z0-9_./-]+$#', $entry[$kind]);
            $this->assertStringNotContainsString('..', $entry[$kind]);
            $file = self::ROOT.'/'.substr($entry[$kind], strlen('plugins/LullAquarium/'));
            $this->assertFileExists($file, $kind);
        }
        $png = (string) file_get_contents(self::ROOT.'/Assets/img/aquarium.png');
        $this->assertSame("\x89PNG", substr($png, 0, 4), 'the thumbnail is a PNG');
    }

    public function testTheSpecMatchesTheEntryAndLullsFormat(): void
    {
        $spec = $this->json('spec.json');
        $this->assertSame('aquarium', $spec['id']);
        $this->assertNotEmpty($spec['title']);
        $this->assertNotEmpty($spec['brief']);
        $this->assertNotEmpty($spec['rubric']);
        $ids = [];
        foreach ($spec['rubric'] as $item) {
            $this->assertMatchesRegularExpression('/^[a-z][a-z0-9-]*$/', $item['id']);
            $this->assertNotEmpty($item['text']);
            $this->assertGreaterThan(0, $item['weight']);
            $this->assertContains($item['check'], ['auto', 'judge']);
            $ids[] = $item['id'];
        }
        $this->assertSame($ids, array_unique($ids));
        foreach (['fpsMin', 'frameMsP95', 'drawCallsMax', 'trianglesMax', 'heapGrowthMaxMB'] as $budget) {
            $this->assertIsNumeric($spec['budgets'][$budget], $budget);
        }
    }

    public function testLullAcceptsTheEntryWithoutErrorsOrWarnings(): void
    {
        if (! class_exists(SaverRegistry::class)) {
            $this->markTestSkipped('Lull is not installed next to this plugin.');
        }
        (new Plugin($this->container))->initialize();
        $registry = new SaverRegistry($this->container, dirname(__DIR__, 2));
        $aquarium = null;
        foreach ($registry->all() as $entry) {
            if ($entry['id'] === 'aquarium') {
                $aquarium = $entry;
            }
        }
        $this->assertNotNull($aquarium);
        $this->assertSame('LullAquarium', $aquarium['plugin']);
        $this->assertSame([], $aquarium['errors']);
        $this->assertSame([], $aquarium['warnings']);
    }
}
