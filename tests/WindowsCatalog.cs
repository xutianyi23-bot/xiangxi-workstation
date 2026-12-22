// SPDX-License-Identifier: GPL-3.0-only
using System;
using System.Linq;
using System.Net;
using System.Threading.Tasks;
using Xiangxi;
using Map=System.Collections.Generic.Dictionary<string,object>;

// Optional online test. Only a fixed journal identifier is sent. No saved workspace,
// provider key, browser session, manuscript, article text or full text is used.
class WindowsCatalog {
    const string TestISSN="1932-6203";
    static int Main() {
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        return Run().GetAwaiter().GetResult();
    }
    static async Task<int> Run() {
        var workspace=new Workspace(null,null,(s,o)=>{});
        int failures=0;
        var watch=System.Diagnostics.Stopwatch.StartNew();
        Console.WriteLine("Anonymous metadata test "+DateTimeOffset.Now.ToString("o")+" / ISSN "+TestISSN);
        try {
            object result=await workspace.Journal(new Map{{"op","journalNames"},{"query",TestISSN}});
            var names=Workspace.Json.Deserialize<Map[]>(Workspace.Json.Serialize(result));
            bool match=names.Any(r=>Workspace.Items(Workspace.Get(r,"issns")).Contains(TestISSN)&&Workspace.Str(r,"title").Length>0);
            Console.WriteLine("Crossref ISSN match "+(match?"PASS":"NO MATCH"));
            if(!match)failures++;
        } catch(Exception error) {
            Console.WriteLine("Crossref ISSN UNAVAILABLE "+error.GetBaseException().GetType().Name);
            failures++;
        }
        try {
            object result=await workspace.Journal(new Map{{"op","journalCatalogPage"},{"query","PLOS ONE"},{"issns",new[]{TestISSN}}});
            var page=Workspace.Json.Deserialize<Map>(Workspace.Json.Serialize(result));
            foreach(string issue in Workspace.Items(Workspace.Get(page,"issues")).OfType<string>())
                Console.WriteLine("Source status "+issue);
            foreach(string source in new[]{"Crossref","Europe PMC"}) {
                int count=Workspace.Rows(page,"rows").Count(x=>Workspace.Str(x,"source")==source&&Workspace.Str(x,"title").Length>0);
                Console.WriteLine(source+" matched journal records "+count+(count>0?" PASS":" UNAVAILABLE"));
                if(count==0)failures++;
            }
        } catch(Exception error) {
            Console.WriteLine("Journal catalogue UNAVAILABLE "+error.GetBaseException().GetType().Name);
            failures++;
        }
        Console.WriteLine("Elapsed milliseconds "+watch.ElapsedMilliseconds);
        Console.WriteLine(failures==0?"Public metadata PASS":"Public metadata incomplete");
        return failures==0?0:1;
    }
}
