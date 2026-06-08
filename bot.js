require("dotenv").config();
const express = require('express');
const app = express();
const port = process.env.PORT || 3000;
app.get('/', (req, res) => res.send('Bot is running!'));
app.listen(port, () => console.log(`Server listening on port ${port}`));

const TelegramBot = require("node-telegram-bot-api");
const fs = require("fs");
const axios = require("axios");
const { MercadoPagoConfig, Payment } = require("mercadopago");

// ========== CONFIG ==========
const TOKEN = process.env.BOT_TOKEN;
const ADMIN_IDS = (process.env.ADMIN_IDS || "").split(",").map(Number);
const MP_ACCESS_TOKEN = process.env.MP_ACCESS_TOKEN;

const BOT_NAME = "TECNEW|GG'S ☮️";
const SUPORTE_USER = "noahzinx2";
const CANAL_LINK = "https://t.me/tecnew7";
const MIN_PIX = 10;
const BONUS_AFILIADO = 2;

// ========== ARQUIVOS ==========
const USERS_FILE = "./users.json";
const GGS_FILE = "./ggs.json";
const METODOS_FILE = "./metodos.json";
const PRICES_FILE = "./prices.json";
const HISTORY_FILE = "./history.json";
const GIFTS_FILE = "./gifts.json";
const AFFILIATES_FILE = "./affiliates.json";
const SWAPS_FILE = "./swaps.json";
const CONFIG_FILE = "./config.json";

function load(file) {
    if (!fs.existsSync(file)) return {};
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) { return {}; }
}
function save(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

let users = load(USERS_FILE);
let ggs = load(GGS_FILE);
let metodos = load(METODOS_FILE);
let prices = load(PRICES_FILE);
let history = load(HISTORY_FILE);
let gifts = load(GIFTS_FILE);
let affiliates = load(AFFILIATES_FILE);
let swaps = load(SWAPS_FILE);
let config = load(CONFIG_FILE);

if (!prices.ggs) prices.ggs = {};
if (!prices.metodos) prices.metodos = {};

if (!prices.ggs["422061"]) prices.ggs["422061"] = 6;
if (!prices.ggs["406655"]) prices.ggs["406655"] = 5;
if (!prices.ggs["512267"]) prices.ggs["512267"] = 8;

// ========== MERCADO PAGO ==========
const mpClient = new MercadoPagoConfig({ accessToken: MP_ACCESS_TOKEN });
const payment = new Payment(mpClient);

// ========== BOT ==========
const bot = new TelegramBot(TOKEN, { polling: true });
let startMedia = null;

// Caches
const userMessages = {};
const userGGNavigation = {};
const userMultipleCart = {}; // Novo cache para compra múltipla interativa

// ========== FUNÇÕES AUXILIARES ==========
function getBinInfoLocal(bin) {
    const binDatabase = {
        "406655": { pais: "BRAZIL", bandeira: "VISA", banco: "BANCO BRADESCO, S.A.", nivel: "SIGNATURE", tipo: "CREDIT" },
        "512267": { pais: "BRAZIL", bandeira: "MASTERCARD", banco: "BANCO COOPERATIVO SICREDI SA", nivel: "BLACK", tipo: "CREDIT" },
        "422061": { pais: "BRAZIL", bandeira: "VISA", banco: "BANCO ITAU", nivel: "PLATINUM", tipo: "CREDIT" }
    };
    return binDatabase[bin] || {
        pais: "BRASIL",
        bandeira: bin.startsWith("4") ? "VISA" : "MASTERCARD",
        banco: "BANCO NÃO IDENTIFICADO",
        nivel: "STANDARD",
        tipo: "CREDIT"
    };
}

async function getBinInfo(bin) {
    const local = getBinInfoLocal(bin);
    if (local.banco !== "BANCO NÃO IDENTIFICADO") return local;
    try {
        const res = await axios.get(`https://binlist.io/lookup/${bin}/`, { timeout: 5000 });
        if (res.data?.scheme) {
            let nivel = "STANDARD";
            const categoria = (res.data.category || "").toLowerCase();
            if (/black|infinite|world elite/.test(categoria)) nivel = "BLACK";
            else if (/platinum|signature/.test(categoria)) nivel = "PLATINUM";
            else if (/gold/.test(categoria)) nivel = "GOLD";
            return {
                pais: res.data.country?.name || "BRASIL",
                bandeira: res.data.scheme?.toUpperCase() || "VISA",
                banco: res.data.bank?.name || "BANCO INTERNACIONAL",
                nivel: nivel,
                tipo: res.data.type?.toUpperCase() || "CREDIT"
            };
        }
    } catch (error) {}
    return local;
}

function getPrecoGG(bin) { return prices.ggs[bin] || 10; }
function getPrecoMetodo(nome) { return prices.metodos[nome] || 10; }

function adicionarHistorico(userId, tipo, nome, detalhes, preco) {
    if (!history[userId]) history[userId] = [];
    history[userId].unshift({
        tipo, nome, detalhes, preco, data: new Date().toISOString()
    });
    if (history[userId].length > 50) history[userId].pop();
    save(HISTORY_FILE, history);
}

function gerarCodigoGift() { return Math.random().toString(36).substring(2, 10).toUpperCase(); }

function mascararNumero(numero) {
    if (!numero || numero.length < 10) return numero;
    const primeiros6 = numero.substring(0, 6);
    const ultimos4 = numero.substring(numero.length - 4);
    const estrelas = "*".repeat(numero.length - 10);
    return `${primeiros6}${estrelas}${ultimos4}`;
}

function contarGgsPorBin(bin) {
    return Object.values(ggs).filter(g => g.bin === bin).length;
}

// ========== SISTEMA DE AFILIADOS ==========
function gerarLinkAfiliado(userId) {
    const username = process.env.BOT_USERNAME || "seubot";
    return `https://t.me/${username}?start=ref_${userId}`;
}

function contarReferencias(userId) {
    if (!affiliates[userId]) return 0;
    return affiliates[userId].referrals || 0;
}

function adicionarBonusAfiliado(userId, valor = BONUS_AFILIADO) {
    if (!users[userId]) users[userId] = { name: "Cliente", saldo: 0 };
    users[userId].saldo += valor;
    save(USERS_FILE, users);
}

// ========== SISTEMA DE TROCAS ==========
function podeTracar(chaveGG) {
    return !swaps[chaveGG];
}

function marcarComoTracado(chaveGG) {
    swaps[chaveGG] = true;
    save(SWAPS_FILE, swaps);
}

function testarStatusGG() {
    const random = Math.random() * 100;
    if (random < 10) return "trocar";
    return "live";
}

function pegarGGAleatoria() {
    const todasGGs = Object.entries(ggs);
    if (!todasGGs.length) return null;
    const [chave, gg] = todasGGs[Math.floor(Math.random() * todasGGs.length)];
    return { chave, gg };
}

// ========== FUNÇÃO SEGURA PARA APAGAR MENSAGEM ==========
async function apagarMensagem(chatId, messageId) {
    try {
        await bot.deleteMessage(chatId, messageId);
    } catch (e) {
        // Ignora erro se não conseguir apagar
    }
}

// ========== ENVIO DO MENU PRINCIPAL ==========
async function enviarMenu(chatId, userId, messageIdParaApagar = null) {
    if (messageIdParaApagar) {
        await apagarMensagem(chatId, messageIdParaApagar);
    }

    const texto = gerarTextoMenu(userId);
    const opts = {
        parse_mode: "HTML",
        reply_markup: {
            inline_keyboard: [
                [{ text: "💎 GGs", callback_data: "menu_ggs" }, { text: "🔧 Métodos", callback_data: "menu_metodos" }],
                [{ text: "📦 Minhas Compras", callback_data: "historico" }],
                [{ text: "💰 Adicionar Saldo", callback_data: "pix" }, { text: "🤑 Afiliado", callback_data: "afiliado" }],
                [{ text: "💬 Suporte", url: `https://t.me/${SUPORTE_USER}` }, { text: "📢 Canal", url: CANAL_LINK }]
            ]
        }
    };

    let sent;
    if (startMedia && startMedia.type === "photo") {
        const photoSource = startMedia.file_id || startMedia.file_path;
        sent = await bot.sendPhoto(chatId, photoSource, {
            caption: texto,
            parse_mode: "HTML",
            reply_markup: opts.reply_markup
        });
    } else {
        sent = await bot.sendMessage(chatId, texto, opts);
    }
    userMessages[chatId] = sent.message_id;
    return sent.message_id;
}

function gerarTextoMenu(userId) {
    const user = users[userId] || { saldo: 0 };
    const refs = contarReferencias(userId);
    return `☮️ Fala aí, beleza? Essa é a nossa Store, sacou?

💰 Recarga via PIX
Recarregue seu saldo de forma rápida e segura utilizando:
/pix VALOR

✅ INFORMAÇÕES:
• Não garantimos aprovação ou o seu trampo
• Garantimos apenas a disponibilidade (live) das GG's
• Trocas e suporte exclusivamente via atendimento
• Qualidade garantida, uso por conta do cliente

─────────────────────────────
🦁 CARTEIRA:
├ ID: ${userId}
├ Saldo: R$ ${user.saldo.toFixed(2)}
└ Referências: ${refs} 🤑`;
}

// ========== COMANDOS ==========
bot.onText(/\/start(?: (.+))?/, async (msg, match) => {
    const userId = msg.from.id;
    const referencia = match[1];

    if (!users[userId]) {
        users[userId] = { name: msg.from.first_name, saldo: 0, pontos: 0, inicioData: new Date().toISOString() };
        
        if (referencia && referencia.startsWith("ref_")) {
            const afiliadorId = parseInt(referencia.replace("ref_", ""));
            if (afiliadorId && !isNaN(afiliadorId) && afiliadorId !== userId) {
                if (!affiliates[afiliadorId]) {
                    affiliates[afiliadorId] = { referrals: 0, referredUsers: [] };
                }
                affiliates[afiliadorId].referrals = (affiliates[afiliadorId].referrals || 0) + 1;
                affiliates[afiliadorId].referredUsers.push(userId);
                save(AFFILIATES_FILE, affiliates);
                adicionarBonusAfiliado(afiliadorId);
                adicionarBonusAfiliado(userId);
                await bot.sendMessage(msg.chat.id, `🎉 Bem-vindo! Você ganhou R$ ${BONUS_AFILIADO.toFixed(2)} de bônus de afiliado!`);
            }
        }
        save(USERS_FILE, users);
    }
    await enviarMenu(msg.chat.id, userId);
});

// /pix
bot.onText(/\/pix(?: (\d+))?/, async (msg, match) => {
    let valor = match[1] ? parseFloat(match[1]) : MIN_PIX;
    if (valor < MIN_PIX) valor = MIN_PIX;
    try {
        const response = await payment.create({
            body: {
                transaction_amount: valor,
                description: `Recarga - ID ${msg.from.id}`,
                payment_method_id: "pix",
                payer: { email: "cliente@store.com", first_name: msg.from.first_name || "Cliente" },
                external_reference: msg.from.id.toString(),
            }
        });
        const qrCode = response.point_of_interaction?.transaction_data?.qr_code;
        if (qrCode) {
            bot.sendMessage(msg.chat.id,
                `💰 *PIX GERADO - R$ ${valor.toFixed(2)}*\n\n` +
                `\`${qrCode}\`\n\n📲 *CÓPIA E COLA ACIMA*\n⏱️ Válido por 30 minutos`,
                { parse_mode: "Markdown" }
            );
            setTimeout(() => {
                const userId = msg.from.id;
                if (!users[userId]) users[userId] = { name: msg.from.first_name, saldo: 0 };
                users[userId].saldo += valor;
                save(USERS_FILE, users);
                const afiliadorId = Object.keys(affiliates).find(key => 
                    affiliates[key].referredUsers && affiliates[key].referredUsers.includes(userId)
                );
                if (afiliadorId) {
                    adicionarBonusAfiliado(parseInt(afiliadorId), valor);
                    bot.sendMessage(parseInt(afiliadorId), `🤑 Seu afiliado recarregou! Você ganhou R$ ${valor.toFixed(2)}`);
                }
                bot.sendMessage(msg.chat.id, `✅ PIX confirmado! R$ ${valor.toFixed(2)} adicionado ao seu saldo.`);
            }, 5000);
        } else {
            bot.sendMessage(msg.chat.id, "❌ Erro ao gerar PIX.");
        }
    } catch (error) {
        console.error("Erro no PIX:", error.message);
        bot.sendMessage(msg.chat.id, "❌ Erro no pagamento.");
    }
});

// /criargift
bot.onText(/\/criargift (.+)/, async (msg, match) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    const valor = parseFloat(match[1]);
    if (isNaN(valor) || valor <= 0) return bot.sendMessage(msg.chat.id, "❌ Use: /criargift 10");
    const codigo = gerarCodigoGift();
    gifts[codigo] = { valor, usado: false, criadoPor: msg.from.id, data: new Date().toISOString() };
    save(GIFTS_FILE, gifts);
    bot.sendMessage(msg.chat.id, `✅ GIFT GERADO!\nCódigo: \`${codigo}\`\nValor: R$ ${valor.toFixed(2)}`, { parse_mode: "Markdown" });
});

// /resgatar
bot.onText(/\/resgatar (.+)/, async (msg, match) => {
    const userId = msg.from.id;
    const codigo = match[1].toUpperCase();
    if (!gifts[codigo]) return bot.sendMessage(msg.chat.id, "❌ Código inválido");
    if (gifts[codigo].usado) return bot.sendMessage(msg.chat.id, "❌ Código já usado");
    gifts[codigo].usado = true;
    gifts[codigo].usadoPor = userId;
    save(GIFTS_FILE, gifts);
    if (!users[userId]) users[userId] = { name: msg.from.first_name, saldo: 0 };
    users[userId].saldo += gifts[codigo].valor;
    save(USERS_FILE, users);
    bot.sendMessage(msg.chat.id, `✅ Resgatado! R$ ${gifts[codigo].valor.toFixed(2)} adicionado.`);
});

// /adicionarccs
bot.onText(/\/adicionarccs/, async (msg) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    bot.sendMessage(msg.chat.id, "🔤 Envie as GGs no formato:\n`4220619671301706|12|2032|491`\n(uma por linha)", { parse_mode: "Markdown" });
    bot.once("message", async (response) => {
        if (!response.text) return;
        const linhas = response.text.split("\n");
        let adicionadas = 0;
        for (const linha of linhas) {
            const cleanLinha = linha.trim();
            if (!cleanLinha) continue;
            const partes = cleanLinha.split("|");
            if (partes.length >= 4) {
                const numeroCompleto = partes[0].trim();
                const bin = numeroCompleto.substring(0, 6);
                const mes = partes[1].trim();
                const ano = partes[2].trim();
                const cvv = partes[3].trim();
                const chave = `${numeroCompleto}|${mes}|${ano}|${cvv}`;
                const info = await getBinInfo(bin);
                ggs[chave] = { bin, numero: numeroCompleto, mes, ano, cvv, ...info };
                adicionadas++;
            }
        }
        save(GGS_FILE, ggs);
        bot.sendMessage(msg.chat.id, `✅ ${adicionadas} CCs adicionadas.`);
    });
});

// /definirpreco
bot.onText(/\/definirpreco (.+?) (.+)/, async (msg, match) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    const bin = match[1];
    const preco = parseFloat(match[2]);
    if (isNaN(preco)) return bot.sendMessage(msg.chat.id, "❌ Preço inválido");
    prices.ggs[bin] = preco;
    save(PRICES_FILE, prices);
    bot.sendMessage(msg.chat.id, `✅ Preço da BIN ${bin} = R$ ${preco.toFixed(2)}`);
});

// /definirfotostart
bot.onText(/\/definirfotostart/, async (msg) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    bot.sendMessage(msg.chat.id, "📸 Envie a imagem .png que será usada no /start");
});

bot.on("photo", async (msg) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    try {
        const fileId = msg.photo[msg.photo.length - 1].file_id;
        const file = await bot.getFile(fileId);
        const fileUrl = `https://api.telegram.org/file/bot${TOKEN}/${file.file_path}`;
        const photoPath = "./start_photo.png";
        const response = await axios.get(fileUrl, { responseType: 'stream' });
        const writeStream = fs.createWriteStream(photoPath);
        response.data.pipe(writeStream);
        writeStream.on('finish', async () => {
            config.startPhotoPath = photoPath;
            save(CONFIG_FILE, config);
            startMedia = { type: "photo", file_path: photoPath };
            bot.sendMessage(msg.from.id, "✅ Foto do menu definida permanentemente!");
        });
        writeStream.on('error', (err) => {
            console.error("Erro ao salvar foto:", err.message);
            bot.sendMessage(msg.from.id, "❌ Erro ao salvar a foto.");
        });
    } catch (err) {
        console.error("Erro ao processar foto:", err.message);
        bot.sendMessage(msg.from.id, "❌ Erro ao processar a foto.");
    }
});

// /adicionarmetodo
bot.onText(/\/adicionarmetodo (.+)/, async (msg, match) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    const nome = match[1];
    bot.sendMessage(msg.chat.id, `📝 Método: "${nome}"\nAgora envie o PREÇO:`);
    bot.once("message", async (precoMsg) => {
        const preco = parseFloat(precoMsg.text);
        if (isNaN(preco)) return bot.sendMessage(msg.chat.id, "❌ Preço inválido!");
        bot.sendMessage(msg.chat.id, `💰 Preço: R$ ${preco}\nAgora envie o CONTEÚDO:`);
        bot.once("message", async (conteudoMsg) => {
            metodos[nome] = { preco, conteudo: conteudoMsg.text };
            prices.metodos[nome] = preco;
            save(METODOS_FILE, metodos);
            save(PRICES_FILE, prices);
            bot.sendMessage(msg.chat.id, `✅ Método "${nome}" adicionado!`);
        });
    });
});

// /removermetodo
bot.onText(/\/removermetodo (.+)/, async (msg, match) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    const nome = match[1];
    if (!metodos[nome]) return bot.sendMessage(msg.chat.id, `❌ Método "${nome}" não existe`);
    delete metodos[nome];
    delete prices.metodos[nome];
    save(METODOS_FILE, metodos);
    save(PRICES_FILE, prices);
    bot.sendMessage(msg.chat.id, `✅ Método "${nome}" removido.`);
});

// /definirbio
bot.onText(/\/definirbio (.+)/, async (msg, match) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    const novaBio = match[1];
    try {
        await bot.setMyDescription(novaBio);
        await bot.setMyShortDescription(novaBio.substring(0, 120));
        bot.sendMessage(msg.chat.id, "✅ Bio do bot atualizada!");
    } catch (err) {
        console.error(err.message);
        bot.sendMessage(msg.chat.id, "❌ Erro ao definir bio.");
    }
});

// /removerfotos
bot.onText(/\/removerfotos/, async (msg) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    try {
        if (config.startPhotoPath && fs.existsSync(config.startPhotoPath)) {
            fs.unlinkSync(config.startPhotoPath);
        }
        config.startPhotoPath = null;
        save(CONFIG_FILE, config);
        startMedia = null;
        bot.sendMessage(msg.chat.id, "✅ Foto do menu removida com sucesso!");
    } catch (err) {
        console.error(err.message);
        bot.sendMessage(msg.chat.id, "❌ Erro ao remover foto.");
    }
});

// /dm - COMANDO DE BROADCAST
bot.onText(/\/dm (.+)/, async (msg, match) => {
    if (!ADMIN_IDS.includes(msg.from.id)) return;
    
    const mensagem = match[1];
    const usuariosIds = Object.keys(users).map(Number);
    
    if (!usuariosIds.length) {
        return bot.sendMessage(msg.chat.id, "❌ Nenhum usuário registrado ainda.");
    }
    
    let enviadas = 0;
    let erros = 0;
    
    for (const userId of usuariosIds) {
        try {
            await bot.sendMessage(userId, `📢 <b>MENSAGEM DO ADMINISTRADOR</b>\n\n${mensagem}`, { parse_mode: "HTML" });
            enviadas++;
        } catch (e) {
            erros++;
        }
    }
    
    bot.sendMessage(msg.chat.id, `✅ <b>BROADCAST CONCLUÍDO</b>\n\n📤 Enviadas: ${enviadas}\n❌ Erros: ${erros}\n👥 Total de usuários: ${usuariosIds.length}`, { parse_mode: "HTML" });
});

// /comandos
bot.onText(/\/comandos/, async (msg) => {
    const comandos = `
<b>🤖 LISTA DE COMANDOS DO BOT</b>

<b>👤 USUÁRIOS:</b>
/start - Iniciar o bot
/pix [VALOR] - Gerar PIX para recarga
/resgatar [CÓDIGO] - Resgatar código gift
/comandos - Ver esta lista

<b>⚙️ ADMIN/DONO:</b>
/adicionarccs - Adicionar CCs
/definirpreco [BIN] [VALOR] - Definir preço
/criargift [VALOR] - Criar código gift
/adicionarmetodo [NOME] - Adicionar método
/removermetodo [NOME] - Remover método
/definirfotostart - Definir foto do menu
/removerfotos - Remover foto do menu
/definirbio [BIO] - Definir bio do bot
/dm [MENSAGEM] - Enviar msg para todos ⭐

<b>📊 INFORMAÇÕES:</b>
• Carteira: ${Object.keys(users).length} usuários
• GGs em estoque: ${Object.keys(ggs).length}
• Métodos: ${Object.keys(metodos).length}

💡 Use /pix 50 para exemplo de recarga
    `;
    
    await bot.sendMessage(msg.chat.id, comandos, { parse_mode: "HTML" });
});

// ========== CALLBACKS ==========
bot.on("callback_query", async (query) => {
    const userId = query.from.id;
    const chatId = query.message.chat.id;
    const oldMessageId = query.message.message_id;
    const data = query.data;
    await bot.answerCallbackQuery(query.id);

    if (data === "pix") {
        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, `💰 Use: /pix VALOR (mínimo R$ ${MIN_PIX})`, { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
        return;
    }

    if (data === "menu_principal") {
        await enviarMenu(chatId, userId, oldMessageId);
        return;
    }

    if (data === "noop") return;

    // ========== AFILIADO ==========
    if (data === "afiliado") {
        const link = gerarLinkAfiliado(userId);
        const refs = contarReferencias(userId);
        const ganhos = refs * BONUS_AFILIADO;
        const txt = `🤑 PROGRAMA DE AFILIADO\n\n✨ Seu link de referência:\n\`${link}\`\n\n📊 Estatísticas:\n├ Referências: ${refs}\n├ Ganhos: R$ ${ganhos.toFixed(2)}\n└ Por referência: R$ ${BONUS_AFILIADO.toFixed(2)}\n\n💰 Sistema:\n• Você ganha R$ ${BONUS_AFILIADO.toFixed(2)} quando alguém usa seu link\n• Seu afiliado também ganha R$ ${BONUS_AFILIADO.toFixed(2)}\n• Ganhos novos a cada recarga do seu afiliado!`;
        const kb = {
            inline_keyboard: [
                [{ text: "📋 Copiar Link", callback_data: "copy_affiliate" }],
                [{ text: "🔙 Menu", callback_data: "menu_principal" }]
            ]
        };
        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, txt, { parse_mode: "Markdown", reply_markup: kb });
        return;
    }

    if (data === "copy_affiliate") {
        const link = gerarLinkAfiliado(userId);
        await bot.answerCallbackQuery(query.id, { text: `Link copiado: ${link}`, show_alert: false });
        return;
    }

    // ========== HISTÓRICO ==========
    if (data === "historico") {
        const hist = history[userId] || [];
        if (!hist.length) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "📦 Nenhuma compra ainda.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        await mostrarHistorico(userId, chatId, oldMessageId, 0);
        return;
    }

    if (data.startsWith("hist_")) {
        const idx = parseInt(data.split("_")[1]);
        const hist = history[userId] || [];
        if (idx >= 0 && idx < hist.length) {
            await mostrarHistorico(userId, chatId, oldMessageId, idx);
        }
        return;
    }

    // ========== GGs ==========
    if (data === "menu_ggs") {
        const bins = [...new Set(Object.values(ggs).map(g => g.bin))];
        if (!bins.length) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Sem GGs no estoque.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        const kb = {
            inline_keyboard: [
                ...bins.map(b => ([{ text: `💳 BIN ${b} (${contarGgsPorBin(b)}) - R$ ${getPrecoGG(b)}`, callback_data: `gg_bin_${b}` }])),
                [{ text: "🔙 Voltar", callback_data: "menu_principal" }]
            ]
        };
        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, "💎 ESCOLHA A BIN:", { reply_markup: kb });
        return;
    }

    if (data.startsWith("gg_bin_")) {
        const bin = data.replace("gg_bin_", "");
        const items = Object.entries(ggs).filter(([,g]) => g.bin === bin);
        if (!items.length) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Esgotado.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Voltar para BINs", callback_data: "menu_ggs" }]] } });
            return;
        }
        userGGNavigation[userId] = { bin, items, currentIndex: 0 };
        await mostrarGG(userId, chatId, oldMessageId, 0);
        return;
    }

    if (data.startsWith("gg_nav_")) {
        const nav = userGGNavigation[userId];
        if (!nav) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "⚠️ Sessão expirada. Volte ao menu.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        let newIdx = nav.currentIndex;
        if (data === "gg_nav_prev") newIdx--;
        if (data === "gg_nav_next") newIdx++;
        if (newIdx < 0) newIdx = nav.items.length - 1;
        if (newIdx >= nav.items.length) newIdx = 0;
        await mostrarGG(userId, chatId, oldMessageId, newIdx);
        return;
    }

    // ========== COMPRA MÚLTIPLA INTERATIVA ==========
    if (data === "comprar_multiplas") {
        const nav = userGGNavigation[userId];
        if (!nav) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "⚠️ Sessão expirada.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        userMultipleCart[userId] = {
            bin: nav.bin,
            items: nav.items,
            quantidade: 1,
            max: Math.min(5, nav.items.length)
        };

        const precoUnitario = getPrecoGG(nav.bin);
        const total = precoUnitario * 1;

        const txt = `🛍️ <b>COMPRA MÚLTIPLA</b>\n\n📋 BIN: ${nav.bin}\n💰 Unitário: R$ ${precoUnitario.toFixed(2)}\n\n<b>Quantidade:</b> 1\n<b>Total:</b> R$ ${total.toFixed(2)}\n\n⬇️ Ajuste abaixo:`;

        const kb = {
            inline_keyboard: [
                [
                    { text: "➖", callback_data: "multi_minus" },
                    { text: "➕", callback_data: "multi_plus" }
                ],
                [
                    { text: "✅ COMPRAR", callback_data: "multi_confirm" },
                    { text: "❌ Cancelar", callback_data: "multi_cancel" }
                ]
            ]
        };

        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, txt, { parse_mode: "HTML", reply_markup: kb });
        return;
    }

    if (data === "multi_plus") {
        const cart = userMultipleCart[userId];
        if (!cart) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "⚠️ Sessão expirada.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        if (cart.quantidade < cart.max) {
            cart.quantidade++;
        } else {
            await bot.answerCallbackQuery(query.id, { text: `Máximo ${cart.max} GGs disponíveis.`, show_alert: true });
            return;
        }

        const precoUnitario = getPrecoGG(cart.bin);
        const total = precoUnitario * cart.quantidade;

        const newText = `🛍️ <b>COMPRA MÚLTIPLA</b>\n\n📋 BIN: ${cart.bin}\n💰 Unitário: R$ ${precoUnitario.toFixed(2)}\n\n<b>Quantidade:</b> ${cart.quantidade}\n<b>Total:</b> R$ ${total.toFixed(2)}\n\n⬇️ Ajuste abaixo:`;

        const kb = {
            inline_keyboard: [
                [
                    { text: "➖", callback_data: "multi_minus" },
                    { text: "➕", callback_data: "multi_plus" }
                ],
                [
                    { text: "✅ COMPRAR", callback_data: "multi_confirm" },
                    { text: "❌ Cancelar", callback_data: "multi_cancel" }
                ]
            ]
        };

        await bot.editMessageText(newText, {
            chat_id: chatId,
            message_id: oldMessageId,
            parse_mode: "HTML",
            reply_markup: kb
        });
        return;
    }

    if (data === "multi_minus") {
        const cart = userMultipleCart[userId];
        if (!cart) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "⚠️ Sessão expirada.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        if (cart.quantidade > 1) {
            cart.quantidade--;
        } else {
            await bot.answerCallbackQuery(query.id, { text: "Mínimo é 1 GG.", show_alert: true });
            return;
        }

        const precoUnitario = getPrecoGG(cart.bin);
        const total = precoUnitario * cart.quantidade;

        const newText = `🛍️ <b>COMPRA MÚLTIPLA</b>\n\n📋 BIN: ${cart.bin}\n💰 Unitário: R$ ${precoUnitario.toFixed(2)}\n\n<b>Quantidade:</b> ${cart.quantidade}\n<b>Total:</b> R$ ${total.toFixed(2)}\n\n⬇️ Ajuste abaixo:`;

        const kb = {
            inline_keyboard: [
                [
                    { text: "➖", callback_data: "multi_minus" },
                    { text: "➕", callback_data: "multi_plus" }
                ],
                [
                    { text: "✅ COMPRAR", callback_data: "multi_confirm" },
                    { text: "❌ Cancelar", callback_data: "multi_cancel" }
                ]
            ]
        };

        await bot.editMessageText(newText, {
            chat_id: chatId,
            message_id: oldMessageId,
            parse_mode: "HTML",
            reply_markup: kb
        });
        return;
    }

    if (data === "multi_confirm") {
        const cart = userMultipleCart[userId];
        if (!cart) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "⚠️ Sessão expirada.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        const quantidade = cart.quantidade;
        const precoUnitario = getPrecoGG(cart.bin);
        const precoTotal = precoUnitario * quantidade;
        const user = users[userId];

        if (!user || user.saldo < precoTotal) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, `❌ <b>SALDO INSUFICIENTE</b>\n\n💰 Total necessário: R$ ${precoTotal.toFixed(2)}\n👛 Seu saldo: R$ ${(user?.saldo || 0).toFixed(2)}\n\n<i>Faltam R$ ${(precoTotal - (user?.saldo || 0)).toFixed(2)}</i>`, { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            delete userMultipleCart[userId];
            return;
        }

        if (cart.items.length < quantidade) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, `❌ Apenas ${cart.items.length} GGs disponíveis no momento.`, { reply_markup: { inline_keyboard: [[{ text: "🔙 Voltar", callback_data: "menu_ggs" }]] } });
            delete userMultipleCart[userId];
            return;
        }

        // Seleciona as primeiras 'quantidade' GGs
        const selecionadas = cart.items.slice(0, quantidade);

        // Debita saldo
        user.saldo -= precoTotal;
        save(USERS_FILE, users);

        let detalhesCompletos = `<b>✅ COMPRA MÚLTIPLA REALIZADA!</b>\n\n📊 Quantidade: ${quantidade}\n💰 Unitário: R$ ${precoUnitario.toFixed(2)}\n<b>Total pago: R$ ${precoTotal.toFixed(2)}</b>\n\n`;

        for (const [chave, gg] of selecionadas) {
            detalhesCompletos += `\n<b>🎟️ GG</b>\n`;
            detalhesCompletos += `💳 ${mascararNumero(gg.numero)}\n`;
            detalhesCompletos += `📅 ${gg.mes}/${gg.ano} | 🔐 ${gg.cvv}\n`;

            // Remove do estoque
            delete ggs[chave];

            const detalhesGG = `💳 BIN: ${gg.bin}\n🌎 ${gg.pais}\n💳 ${gg.bandeira}\n🏦 ${gg.banco}\n🏆 ${gg.nivel}\n🔑 ${gg.tipo}\n\n💳 ${gg.numero}\n📅 ${gg.mes}/${gg.ano}\n🔐 ${gg.cvv}`;
            adicionarHistorico(userId, "gg", `BIN ${gg.bin}`, detalhesGG, precoUnitario);
        }

        save(GGS_FILE, ggs);
        detalhesCompletos += `\n💰 <b>Saldo restante: R$ ${user.saldo.toFixed(2)}</b>`;

        delete userGGNavigation[userId];
        delete userMultipleCart[userId];

        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, detalhesCompletos, { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
        return;
    }

    if (data === "multi_cancel") {
        delete userMultipleCart[userId];
        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, "❌ Compra múltipla cancelada.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Voltar para GGs", callback_data: "menu_ggs" }]] } });
        return;
    }

    if (data.startsWith("comprar_gg_")) {
        const chave = data.replace("comprar_gg_", "");
        const gg = ggs[chave];
        if (!gg) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Já foi vendida.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Voltar para GGs", callback_data: "menu_ggs" }]] } });
            return;
        }
        const preco = getPrecoGG(gg.bin);
        if (!users[userId] || users[userId].saldo < preco) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, `❌ Saldo insuficiente. Você tem R$ ${(users[userId]?.saldo || 0).toFixed(2)}`, { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        users[userId].saldo -= preco;
        delete ggs[chave];
        save(USERS_FILE, users);
        save(GGS_FILE, ggs);
        const detalhesCompletos = `💳 BIN: ${gg.bin}\n🌎 ${gg.pais}\n💳 ${gg.bandeira}\n🏦 ${gg.banco}\n🏆 ${gg.nivel}\n🔑 ${gg.tipo}\n\n💳 ${gg.numero}\n📅 ${gg.mes}/${gg.ano}\n🔐 ${gg.cvv}`;
        adicionarHistorico(userId, "gg", `BIN ${gg.bin}`, detalhesCompletos, preco);
        delete userGGNavigation[userId];
        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, `✅ COMPRA REALIZADA!\n\n${detalhesCompletos}\n\n💰 Saldo restante: R$ ${users[userId].saldo.toFixed(2)}`, { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
        return;
    }

    // ========== TROCAR GG DO HISTÓRICO ==========
    if (data.startsWith("trocar_hist_")) {
        const idx = parseInt(data.split("_")[2]);
        const hist = history[userId] || [];
        if (idx < 0 || idx >= hist.length) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Compra não encontrada.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        const item = hist[idx];
        if (item.tipo !== "gg") {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Apenas GGs podem ser testadas.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        const lines = item.detalhes.split("\n");
        const numeroLine = lines.find(l => l.includes("💳") && !l.includes("BIN"));
        const dataLine = lines.find(l => l.includes("📅"));
        const cvvLine = lines.find(l => l.includes("🔐"));
        if (!numeroLine || !dataLine || !cvvLine) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Erro ao identificar a GG.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        const numero = numeroLine.split(" ")[1];
        const mesAno = dataLine.split(" ")[1];
        const cvv = cvvLine.split(" ")[1];
        const [mes, ano] = mesAno.split("/");
        const chave = `${numero}|${mes}|${ano}|${cvv}`;

        if (!podeTracar(chave)) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "⚠️ Esta GG já foi testada uma vez. Não é possível testar novamente!", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        marcarComoTracado(chave);

        const verificandoMsg = await bot.sendMessage(chatId, "🔄 **Verificando a GG no sistema...**\n⏳ Aguarde alguns segundos.", { parse_mode: "Markdown" });

        await new Promise(resolve => setTimeout(resolve, 5000));

        await apagarMensagem(chatId, verificandoMsg.message_id);

        const status = testarStatusGG();

        if (status === "live") {
            await bot.sendMessage(chatId, `✅ **RESULTADO DA VERIFICAÇÃO**\n\n🟢 A GG foi testada no CHK e está **LIVE**!\n\n💳 \`${numero}\`\n📅 ${mes}/${ano}\n🔐 ${cvv}\n\n✨ Você pode usar a GG normalmente.`, { parse_mode: "Markdown", reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }

        if (status === "trocar") {
            const novaGG = pegarGGAleatoria();
            if (!novaGG) {
                await bot.sendMessage(chatId, `⚠️ **RESULTADO DA VERIFICAÇÃO**\n\n🔴 A GG foi testada no CHK e está **DIE**.\n\n💳 \`${numero}\`\n📅 ${mes}/${ano}\n🔐 ${cvv}\n\n❌ Infelizmente não temos outra GG em estoque no momento para a troca.`, { parse_mode: "Markdown", reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
                return;
            }

            const { chave: novaChave, gg: novaGGData } = novaGG;
            const detalhesNova = `💳 BIN: ${novaGGData.bin}\n🌎 ${novaGGData.pais}\n💳 ${novaGGData.bandeira}\n🏦 ${novaGGData.banco}\n🏆 ${novaGGData.nivel}\n🔑 ${novaGGData.tipo}\n\n💳 ${novaGGData.numero}\n📅 ${novaGGData.mes}/${novaGGData.ano}\n🔐 ${novaGGData.cvv}`;
            hist[idx].detalhes = detalhesNova;
            save(HISTORY_FILE, history);
            delete ggs[novaChave];
            save(GGS_FILE, ggs);

            await bot.sendMessage(chatId, `🔄 **RESULTADO DA VERIFICAÇÃO**\n\n🔴 A GG foi testada no CHK e está **DIE**.\n\n✅ **TROCA REALIZADA COM SUCESSO!**\n\nVocê recebeu uma nova GG:\n\n${detalhesNova}`, { parse_mode: "HTML", reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
    }

    // ========== MÉTODOS ==========
    if (data === "menu_metodos") {
        const nomes = Object.keys(metodos);
        if (!nomes.length) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Sem métodos disponíveis.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        const kb = {
            inline_keyboard: [
                ...nomes.map(n => ([{ text: `🔧 ${n} - R$ ${getPrecoMetodo(n)}`, callback_data: `metodo_${n}` }])),
                [{ text: "🔙 Voltar", callback_data: "menu_principal" }]
            ]
        };
        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, "🔧 ESCOLHA O MÉTODO:", { reply_markup: kb });
        return;
    }

    if (data.startsWith("metodo_")) {
        const nome = data.replace("metodo_", "");
        const metodo = metodos[nome];
        if (!metodo) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, "❌ Método não encontrado.", { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        const preco = getPrecoMetodo(nome);
        if (!users[userId] || users[userId].saldo < preco) {
            await apagarMensagem(chatId, oldMessageId);
            await bot.sendMessage(chatId, `❌ Saldo insuficiente. Você tem R$ ${(users[userId]?.saldo || 0).toFixed(2)}`, { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
            return;
        }
        users[userId].saldo -= preco;
        save(USERS_FILE, users);
        adicionarHistorico(userId, "metodo", nome, metodo.conteudo, preco);
        await apagarMensagem(chatId, oldMessageId);
        await bot.sendMessage(chatId, `✅ COMPRA REALIZADA!\n\n🔑 CONTEÚDO:\n${metodo.conteudo}\n\n💰 Saldo restante: R$ ${users[userId].saldo.toFixed(2)}`, { reply_markup: { inline_keyboard: [[{ text: "🔙 Menu", callback_data: "menu_principal" }]] } });
        return;
    }
});

// ========== FUNÇÕES DE EXIBIÇÃO ==========
async function mostrarHistorico(userId, chatId, oldMessageId, index) {
    const hist = history[userId] || [];
    if (!hist.length) return;

    const item = hist[index];
    const dataF = new Date(item.data).toLocaleString("pt-BR");
    let txt = `📦 SUA COMPRA (${index+1}/${hist.length})\n\n${item.tipo === "gg" ? "💎 CC" : "🔧 MÉTODO"}: ${item.nome}\n💰 R$ ${item.preco.toFixed(2)}\n📅 ${dataF}\n\n${item.detalhes}`;

    let podeTestar = false;
    let testButton = [];
    if (item.tipo === "gg") {
        const lines = item.detalhes.split("\n");
        const numeroLine = lines.find(l => l.includes("💳") && !l.includes("BIN"));
        const dataLine = lines.find(l => l.includes("📅"));
        const cvvLine = lines.find(l => l.includes("🔐"));
        if (numeroLine && dataLine && cvvLine) {
            const numero = numeroLine.split(" ")[1];
            const mesAno = dataLine.split(" ")[1];
            const cvv = cvvLine.split(" ")[1];
            const [mes, ano] = mesAno.split("/");
            const chave = `${numero}|${mes}|${ano}|${cvv}`;
            podeTestar = podeTracar(chave);
            if (podeTestar) {
                testButton = [{ text: "🔄 Testar CHK", callback_data: `trocar_hist_${index}` }];
            } else {
                testButton = [{ text: "✖️ Já Testada", callback_data: "noop" }];
            }
        }
    }

    const kb = {
        inline_keyboard: [
            testButton,
            [
                (index > 0 ? { text: "◀️", callback_data: `hist_${index-1}` } : { text: "◀️", callback_data: "noop" }),
                (index < hist.length-1 ? { text: "▶️", callback_data: `hist_${index+1}` } : { text: "▶️", callback_data: "noop" })
            ],
            [{ text: "🔙 Menu", callback_data: "menu_principal" }]
        ].filter(row => row.length > 0)
    };

    await apagarMensagem(chatId, oldMessageId);
    await bot.sendMessage(chatId, txt, { reply_markup: kb });
}

async function mostrarGG(userId, chatId, oldMessageId, index) {
    const nav = userGGNavigation[userId];
    if (!nav) return;
    const [chave, gg] = nav.items[index];
    nav.currentIndex = index;
    const txt = `💎 GG (${index + 1}/${nav.items.length})\n\n💳 BIN: ${gg.bin}\n🌎 ${gg.pais}\n💳 ${gg.bandeira}\n🏦 ${gg.banco}\n🏆 ${gg.nivel}\n🔑 ${gg.tipo}\n\n💳 ${mascararNumero(gg.numero)}\n📅 ${gg.mes}/${gg.ano}\n🔐 ${gg.cvv}\n\n💰 Preço: R$ ${getPrecoGG(gg.bin).toFixed(2)}`;
    const kb = {
        inline_keyboard: [
            [{ text: "💰 Comprar 1", callback_data: `comprar_gg_${chave}` }],
            [{ text: "🛍️ Comprar Múltiplas (até 5)", callback_data: "comprar_multiplas" }],
            [
                (index > 0 ? { text: "◀️", callback_data: "gg_nav_prev" } : { text: "◀️", callback_data: "noop" }),
                (index < nav.items.length - 1 ? { text: "▶️", callback_data: "gg_nav_next" } : { text: "▶️", callback_data: "noop" })
            ],
            [{ text: "🔙 Voltar", callback_data: "menu_ggs" }]
        ]
    };
    await apagarMensagem(chatId, oldMessageId);
    await bot.sendMessage(chatId, txt, { reply_markup: kb });
}

// ========== INICIALIZAÇÃO ==========
async function inicializarBot() {
    if (config.startPhotoPath && fs.existsSync(config.startPhotoPath)) {
        startMedia = { type: "photo", file_path: config.startPhotoPath };
    }
    console.log("✅ Bot iniciado com sucesso!");
    console.log("🎁 Sistema de compra múltipla interativa ativado (+ e -)!");
    console.log("📢 Sistema de broadcast /dm ativado!");
    console.log("📖 Comando /comandos disponível!");
}

inicializarBot();

process.on('uncaughtException', (err) => {
    console.error('❌ Erro Crítico:', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Promessa Rejeitada:', reason?.message || reason);
});