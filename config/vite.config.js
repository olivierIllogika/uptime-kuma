import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import visualizer from "rollup-plugin-visualizer";
import viteCompression from "vite-plugin-compression";
import { execSync } from "node:child_process";

const postCssScss = require("postcss-scss");
const postcssRTLCSS = require("postcss-rtlcss");

const viteCompressionFilter = /\.(js|mjs|json|css|html|svg)$/i;

/**
 * Run a git command, returning an empty string when git or the repository is not available
 * @param {string} command Git command line
 * @returns {string} Trimmed output, or an empty string
 */
function git(command) {
    try {
        return execSync(`git ${command}`, { stdio: ["ignore", "pipe", "ignore"] })
            .toString()
            .trim();
    } catch (e) {
        return "";
    }
}

/**
 * Public https URL of the repository this build comes from, taken from the "origin" remote.
 * The environment variable BUILD_REPO_URL overrides git.
 * @returns {string} For example https://github.com/owner/repo, or an empty string when unknown
 */
function getRepoUrl() {
    // Never let credentials embedded in an https remote (https://user:token@host/...) reach the public bundle
    const raw = (process.env.BUILD_REPO_URL || git("remote get-url origin")).replace(/^(https?:\/\/)[^/@]+@/, "$1");
    const match = raw.match(/^(?:git@|ssh:\/\/git@|https?:\/\/)([^/:]+)[/:](.+?)(?:\.git)?\/?$/);
    return match ? `https://${match[1]}/${match[2]}` : "";
}

/**
 * Describe which branch and commit this frontend was built from, so a custom build can be told apart.
 * The environment variables BUILD_BRANCH and BUILD_COMMIT override git (for builds without a .git folder).
 * @returns {{branch: string, commit: string, dirty: boolean, builtAt: string, label: string, repoUrl: string}} Build info
 */
function getBuildInfo() {
    let branch = process.env.BUILD_BRANCH || git("rev-parse --abbrev-ref HEAD");
    if (branch === "HEAD") {
        branch = ""; // detached, e.g. a tag checkout
    }
    const commit = process.env.BUILD_COMMIT || git("rev-parse --short=8 HEAD");
    const dirty = !process.env.BUILD_COMMIT && git("status --porcelain") !== "";

    let label = [branch, commit].filter(Boolean).join(" @ ");
    if (label && dirty) {
        label += " (+local changes)";
    }

    return { branch, commit, dirty, builtAt: new Date().toISOString(), label, repoUrl: getRepoUrl() };
}

// https://vitejs.dev/config/
export default defineConfig({
    server: {
        port: 3000,
    },
    define: {
        FRONTEND_VERSION: JSON.stringify(process.env.npm_package_version),
        BUILD_INFO: JSON.stringify(getBuildInfo()),
        "process.env": {},
    },
    plugins: [
        vue(),
        visualizer({
            filename: "tmp/dist-stats.html",
        }),
        viteCompression({
            algorithm: "gzip",
            filter: viteCompressionFilter,
        }),
        viteCompression({
            algorithm: "brotliCompress",
            filter: viteCompressionFilter,
        }),
    ],
    css: {
        postcss: {
            parser: postCssScss,
            map: false,
            plugins: [postcssRTLCSS],
        },
    },
    build: {
        commonjsOptions: {
            include: [/.js$/],
        },
        rollupOptions: {
            output: {
                manualChunks(id, { getModuleInfo, getModuleIds }) {},
            },
        },
    },
});
