import { GoogleGenerativeAI } from "@google/generative-ai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import readline from "readline/promises";
import dotenv from "dotenv";

dotenv.config();

const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY;
if (!GOOGLE_API_KEY) {
    throw new Error("GOOGLE_API_KEY is not set");
}

class MCPClient {
    private mcp: Client;
    private genAI: GoogleGenerativeAI;
    private model: any;
    private transport: StdioClientTransport | null = null;
    private tools: any[] = [];

    constructor() {
        // Initialize Gemini client and MCP client
        this.genAI = new GoogleGenerativeAI(GOOGLE_API_KEY!);
        this.model = this.genAI.getGenerativeModel({ model: "gemini-2.0-flash" });
        this.mcp = new Client({ name: "mcp-client-cli", version: "1.0.0" });
    }

    async connectToServer(serverScriptPath: string) {
        /**
         * Connect to an MCP server
         *
         * @param serverScriptPath - Path to the server script (.py or .js)
         */
        try {
            // Determine script type and appropriate command
            const isJs = serverScriptPath.endsWith(".js");
            const isPy = serverScriptPath.endsWith(".py");
            const isTs = serverScriptPath.endsWith(".ts");

            if (!isJs && !isPy && !isTs) {
                throw new Error("Server script must be a .js, .ts, or .py file");
            }

            const command = isPy
                ? process.platform === "win32"
                    ? "python"
                    : "python3"
                : "npx";

            const args = isPy
                ? [serverScriptPath]
                : ["tsx", serverScriptPath];

            // Initialize transport and connect to server
            this.transport = new StdioClientTransport({
                command,
                args,
            });
            this.mcp.connect(this.transport);

            // List available tools
            const toolsResult = await this.mcp.listTools();
            this.tools = toolsResult.tools.map((tool) => {
                return {
                    name: tool.name,
                    description: tool.description,
                    input_schema: tool.inputSchema,
                };
            });
            console.log(
                "Connected to server with tools:",
                this.tools.map(({ name }) => name),
            );
        } catch (e) {
            console.log("Failed to connect to MCP server: ", e);
            throw e;
        }
    }

    async processQuery(query: string) {
        try {
            // Convert MCP tools to Gemini Tool format, sanitizing input_schema
            const toolDefinitions = this.tools.map((tool) => {
                // Deep-clone the schema and remove unwanted properties
                const sanitizedParameters = JSON.parse(JSON.stringify(tool.input_schema));
                delete sanitizedParameters.additionalProperties;
                delete sanitizedParameters.$schema;
                return {
                    functionDeclarations: [{
                        name: tool.name,
                        description: tool.description,
                        parameters: sanitizedParameters
                    }]
                };
            });

            const model = this.genAI.getGenerativeModel({
                model: "gemini-2.0-flash",
                generationConfig: { temperature: 0.1 }
            });

            const chat = model.startChat({
                tools: toolDefinitions  // Now matches the Tool[] type
            });

            const result = await chat.sendMessage(query);
            const response = await result.response;
            const finalText: string[] = [];

            if (response.candidates?.[0]?.content?.parts?.[0]?.functionCall) {
                const functionCall = response.candidates[0].content.parts[0].functionCall;
                const toolName = functionCall.name;
                const toolArgs = functionCall.args;

                const toolResult = await this.mcp.callTool({
                    name: toolName,
                    arguments: toolArgs as { [x: string]: unknown },
                });

                // Convert toolResult.content to a readable string
                const resultContent =
                    typeof toolResult.content === "string"
                        ? toolResult.content
                        : JSON.stringify(toolResult.content, null, 2);

                finalText.push(
                    `[Calling ${toolName} with ${JSON.stringify(toolArgs)}]`,
                    resultContent
                );
            } else if (response.text()) {
                finalText.push(response.text());
            } else {
                finalText.push("Sorry, I couldn't process that query.");
            }

            return finalText.join("\n");
        } catch (error) {
            console.error("Error processing query:", error);
            return "Sorry, there was an error processing your query.";
        }
    }

    async chatLoop() {
        /**
         * Run an interactive chat loop
         */
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        });

        try {
            console.log("\nMCP Client Started!");
            console.log("Type your queries or 'quit' to exit.");

            while (true) {
                try {
                    const message = await rl.question("\nQuery: ");
                    if (message.toLowerCase() === "quit") {
                        break;
                    }
                    const response = await this.processQuery(message);
                    console.log("\n" + response);
                } catch (error) {
                    console.error("Error in chat loop:", error);
                    console.log("\nPlease try again or type 'quit' to exit.");
                }
            }
        } finally {
            rl.close();
        }
    }

    async cleanup() {
        /**
         * Clean up resources
         */
        await this.mcp.close();
    }
}

async function main() {
    if (process.argv.length < 3) {
        console.log("Usage: node build/index.js <path_to_server_script>");
        return;
    }
    const mcpClient = new MCPClient();
    try {
        await mcpClient.connectToServer(process.argv[2]);
        await mcpClient.chatLoop();
    } finally {
        await mcpClient.cleanup();
        process.exit(0);
    }
}

main();