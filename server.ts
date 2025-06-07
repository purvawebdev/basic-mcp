import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// Create server instance
const server = new McpServer({
    name: "calculator",
    version: "1.0.0"
});

// Register calculator tools
server.tool(
    "add",
    "Add two numbers",
    {
        a: z.number().describe("First number"),
        b: z.number().describe("Second number")
    },
    async ({ a, b }) => {
        const result = a + b;
        return {
            content: [
                {
                    type: "text",
                    text: `${a} + ${b} = ${result}`
                }
            ]
        };
    }
);

server.tool(
    "multiply",
    "Multiply two numbers",
    {
        a: z.number().describe("First number"),
        b: z.number().describe("Second number")
    },
    async ({ a, b }) => {
        const result = a * b;
        return {
            content: [
                {
                    type: "text",
                    text: `${a} × ${b} = ${result}`
                }
            ]
        };
    }
);

// Start the server
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Calculator MCP Server running on stdio");
}

main().catch((error) => {
    console.error("Fatal error in main():", error);
    process.exit(1);
});