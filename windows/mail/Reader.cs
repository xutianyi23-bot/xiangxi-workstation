// Copyright © 2026 徐天翼（笔名：鸡腿堡）
// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Threading;
using System.Text;
using MailKit;
using MailKit.Search;
using MailKit.Security;
using MailKit.Net.Imap;
using MimeKit;
using MimeKit.Text;
using Map=System.Collections.Generic.Dictionary<string,object>;

namespace Xiangxi.Mail {
    public static class Reader {
        static string Field(HeaderList headers,string field){return headers[field]??"";}
        static Map Item(uint id,HeaderList headers,MimeMessage message) {
            string body="",issue="";
            if(message==null)issue="邮件超过 24 MB，请粘贴审稿正文。";
            else{
                body=message.GetTextBody(TextFormat.Plain);
                if(String.IsNullOrWhiteSpace(body)){
                    string html=message.GetTextBody(TextFormat.Html);
                    if(!String.IsNullOrWhiteSpace(html))body=new HtmlToText().Convert(html);
                }
                if(body!=null&&body.Length>1000000){body="";issue="邮件正文过长，请粘贴需要处理的部分。";}
            }
            return new Map{{"uid",id},{"mid",Field(headers,"Message-Id")},{"subject",Field(headers,"Subject")},
                {"sender",Field(headers,"From")},{"date",Field(headers,"Date")},{"body",body??""},{"issue",issue}};
        }
        public static Map Parse(byte[] data) {
            using(var input=new MemoryStream(data))
            using(var mail=MimeMessage.Load(input))return Item(1,mail.Headers,mail);
        }
        public static Map Read(string host,int port,string user,string secret,string previous,uint cursor) {
            using(var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(95)))
            using(var client=new ImapClient()) {
                var token=timeout.Token;client.Timeout=22000;
                client.Connect(host,port,SecureSocketOptions.SslOnConnect,token);
                client.Authenticate(user,secret,token);
                IMailFolder inbox=client.Inbox;
                inbox.Open(FolderAccess.ReadOnly,token);
                string epoch=inbox.UidValidity.ToString();
                if(epoch!=previous)cursor=0;
                if(cursor==UInt32.MaxValue)throw new InvalidDataException("邮箱序号无效。");
                var filter=cursor==0?(SearchQuery)SearchQuery.DeliveredAfter(DateTime.Today.AddDays(-7)):
                    SearchQuery.Uids(new UniqueIdRange(new UniqueId(cursor+1),UniqueId.MaxValue));
                var list=inbox.Search(filter,token).Where(id=>id.Id>cursor).OrderBy(id=>id.Id).Take(13).ToArray();
                var messages=new List<Map>();
                if(list.Length!=0){
                    var batch=list.Take(12).ToArray();
                    var sizes=inbox.Fetch(batch,new FetchRequest(MessageSummaryItems.UniqueId|MessageSummaryItems.Size),token)
                        .ToDictionary(item=>item.UniqueId.Id,item=>item.Size);
                    foreach(var uid in batch){
                        long? size;
                        if(!sizes.TryGetValue(uid.Id,out size)||!size.HasValue)throw new IOException("邮件目录已变化，请稍后重试。");
                        if(size.Value>24000000)messages.Add(Item(uid.Id,inbox.GetHeaders(uid,token),null));
                        else using(var mail=inbox.GetMessage(uid,token))messages.Add(Item(uid.Id,mail.Headers,mail));
                        cursor=uid.Id;
                    }
                }
                client.Disconnect(true,token);
                return new Map{{"items",messages},{"epoch",epoch},{"cursor",cursor},{"more",list.Length>12}};
            }
        }
    }
}
