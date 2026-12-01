"""Build an installable, self-contained VSIX with the current Python engine."""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]


def package(output=None):
    source = ROOT / 'vscode-extension'
    manifest = json.loads((source / 'package.json').read_text(encoding='utf-8'))
    version = manifest['version']
    if output is None:
        output = ROOT / 'dist' / f"{manifest['name']}-{version}.vsix"
    vsix_manifest = f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata><Identity Language="en-US" Id="{manifest['name']}" Version="{version}" Publisher="knitcode-local"/><DisplayName>{manifest['displayName']}</DisplayName><Description xml:space="preserve">Python code relationships and Git evidence</Description><Tags>python,visualization</Tags><Categories>Visualization</Categories><GalleryFlags>Public</GalleryFlags><Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.85.0"/><Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/></Properties><Icon>extension/media/icon.png</Icon></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
<Dependencies/><Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/><Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.png" Addressable="true"/></Assets></PackageManifest>'''
    content_types = '''<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="json" ContentType="application/json"/><Default Extension="js" ContentType="application/javascript"/><Default Extension="css" ContentType="text/css"/><Default Extension="py" ContentType="text/plain"/><Default Extension="md" ContentType="text/markdown"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="vsixmanifest" ContentType="text/xml"/></Types>'''
    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        archive.writestr('extension.vsixmanifest', vsix_manifest)
        archive.writestr('[Content_Types].xml', content_types)
        for relative in ['package.json', 'extension.js', 'README.md', 'DEVELOPMENT_KO.md', 'USER_GUIDE_KO.md', 'VISUALIZATION_KO.md', 'media/map.js', 'media/map.css','media/bmode.js', 'media/bmode.css', 'media/code-map.js', 'media/code-map.css', 'media/workbench.js', 'media/workbench.css', 'media/icon.png', 'media/icon.svg', 'THIRD_PARTY_NOTICES.md']:
            archive.write(source / relative, 'extension/' + relative)
        archive.write(source / 'natural_language/chat-response.schema.json', 'extension/natural_language/chat-response.schema.json')
        for directory in ('natural_language', 'media/natural_language'):
            for file in sorted((source / directory).iterdir()):
                if file.is_file() and file.suffix in {'.js', '.py', '.css'}:
                    archive.write(file, 'extension/' + file.relative_to(source).as_posix())
        for file in sorted((source / 'docs' / 'notion-ui-share-20261129').rglob('*')):
            if file.is_file() and file.suffix in {'.md', '.png'}:
                archive.write(file, 'extension/' + file.relative_to(source).as_posix())
        for file in sorted((source / 'docs' / 'images').glob('*.png')):
            archive.write(file, 'extension/' + file.relative_to(source).as_posix())
        for file in sorted(ROOT.glob('*.py')):
            archive.write(file, 'extension/vendor/' + file.name)
        for file in sorted((ROOT / 'runtime_validation').glob('*.py')):
            archive.write(file, 'extension/vendor/runtime_validation/' + file.name)
        archive.write(ROOT / 'viewer_template.html', 'extension/vendor/viewer_template.html')
        # KnitCode Git Validation UI PATCH v1: ship isolated Git logic with the VSIX.
        extra = ROOT / 'git_validation'
        if extra.is_dir():
            for file in sorted(extra.rglob('*')):
                if file.is_file() and file.suffix in ('.py', '.html') and not any(
                    part in ('__pycache__', '.pytest_cache', 'tests', 'output') for part in file.relative_to(extra).parts
                ):
                    archive.write(file, 'extension/vendor/git_validation/' + file.relative_to(extra).as_posix())
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output')
    print(package(parser.parse_args().output).resolve())
