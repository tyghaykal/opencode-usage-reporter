#!/usr/bin/env bash
# Install script for opencode-usage-reporter

set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$PLUGIN_DIR/../../.." && pwd)"

echo "📦 Installing opencode-usage-reporter..."
echo "   Plugin dir: $PLUGIN_DIR"
echo "   Project root: $PROJECT_ROOT"

# 1. Install dependencies
echo ""
echo "📥 Installing dependencies..."
cd "$PLUGIN_DIR"
npm install

# 2. Build
echo ""
echo "🔨 Building..."
npm run build

# 3. Verify build
if [[ ! -f "$PLUGIN_DIR/dist/index.js" ]]; then
  echo "❌ Build failed - dist/index.js not found"
  exit 1
fi

if [[ ! -f "$PLUGIN_DIR/dist/cli.js" ]]; then
  echo "❌ Build failed - dist/cli.js not found"
  exit 1
fi

echo "✅ Build successful"

# 4. Show configuration instructions
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📝 Configuration"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Add to your opencode.json:"
echo ""
cat << 'EOF'
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "./.opencode/plugins/opencode-usage-reporter",
      "options": {
        "endpoint": "https://your-admin.example.com/api/usage",
        "apiKey": "your-team-api-key"
      }
    }
  ]
}
EOF
echo ""
echo "Then configure:"
echo "  $PLUGIN_DIR/dist/cli.js set endpoint https://your-admin.example.com/api/usage"
echo "  $PLUGIN_DIR/dist/cli.js set apiKey your-secret-key"
echo "  $PLUGIN_DIR/dist/cli.js test-connection"
echo ""
echo "Or use environment variables:"
echo "  export OPENCODE_USAGE_ENDPOINT=https://your-admin.example.com/api/usage"
echo "  export OPENCODE_USAGE_API_KEY=your-secret-key"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✅ Installation complete!"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"